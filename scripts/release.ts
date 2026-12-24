#!/usr/bin/env bun
import { generateKeyPairSync } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { buildNumber, unregisterApp } from '../src/desktop/app';
import { DEVELOPER_ID, submitForNotarization } from '../src/desktop/apple';
import {
  FEED_URL,
  PRODUCT_NAME,
  RELEASES_URL,
  REPO,
  UPDATES_KEY_ACCOUNT,
  UPDATES_PUBLIC_KEY,
} from '../src/desktop/product';
import { sparkle } from '../src/desktop/sparkle';
import { appcastPaths, appcastProblems, readAppcast, type Appcast } from '../src/release/appcast';
import { downloadAssets, listReleases, type Release } from '../src/release/github';
import { CHANGELOG, releaseNotes, type ReleaseNotes } from '../src/release/notes';
import { publishRelease } from '../src/release/publish';
import { ROOT } from '../src/server/spawn';
import { CommandError, run, runLong } from '../src/update/run';

// Publishes a version of Stripbay.app on the GitHub Releases of Stripbay, from the owner's Mac: the Developer ID
// certificate and the EdDSA key of the updates never leave his keychain.
//
//   bun scripts/release.ts <version> --notarize <profile>   publishes <version>, which package.json gives
//   bun scripts/release.ts <version> --dry-run              all of it but the certificate, Apple and the publication
//
//   build ─▶ sign (Developer ID) ─▶ disk image ─▶ notarize + staple ─▶ appcast + deltas (Sparkle)
//     ─▶ draft release: disk image, deltas, appcast.xml, notes ─▶ each file checked on GitHub ─▶ published, latest
//
// <profile> is a keychain profile of `xcrun notarytool store-credentials`. The app is built from the commit of the
// checkout, which a real run wants at origin/main: the tag names that commit. Its notes are the section of the version
// in CHANGELOG.md, at that commit too. The deltas update from the disk images of the previous versions, downloaded
// from their releases. Everything it makes stays in build/release-<version>, or --out.

const DELTAS = 5; // the previous versions an update has a delta from, Sparkle's default
const DRY_RUN_KEY = 'dry-run.key'; // a key of its own, which no published app accepts

// The EdDSA key the files of a version are signed with: the public half the app carries, and the arguments of
// generate_appcast that name the private half.
interface SigningKey {
  publicKey: string;
  args: string[];
}

const PackageJson = z.object({ version: z.string() });

const OWNER_KEY: SigningKey = { publicKey: UPDATES_PUBLIC_KEY, args: ['--account', UPDATES_KEY_ACCOUNT] };

interface Plan {
  version: string;
  notarize: string | null; // the notarytool profile, null in a dry run
  target: string; // the commit the app is built from, which the tag names
  notes: ReleaseNotes; // the section of the version in CHANGELOG.md
  previous: string[]; // the latest published versions, newest first, which the update has a delta from
  blocked: string[]; // what a real run would refuse, listed by a dry run
}

interface Made {
  folder: string;
  files: string[]; // what the release carries: the disk image, the deltas, appcast.xml
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'dry-run': { type: 'boolean' }, notarize: { type: 'string' }, out: { type: 'string' } },
});
await main().catch(failed);

async function main(): Promise<void> {
  const version = positionals[0];
  const notarize = values.notarize ?? null;
  if (!version || Boolean(values['dry-run']) === Boolean(notarize)) {
    throw new Error('Usage: bun scripts/release.ts <version> --notarize <profile> | --dry-run');
  }
  const plan = await planOf(version, notarize);
  const made = await makeVersion(plan);
  if (plan.notarize) await publish(plan, made);
  else printDryRun(plan, made);
}

// Refused when the version is wrong, and for a real run when it cannot be published.
async function planOf(version: string, notarize: string | null): Promise<Plan> {
  const releases = await listReleases();
  const previous = publishedVersions(releases).slice(0, DELTAS);
  const target = (await git(['rev-parse', 'HEAD'])).trim();
  const packaged = PackageJson.parse(JSON.parse(await git(['show', `${target}:package.json`]))).version;
  const notes = releaseNotes(await git(['show', `${target}:${CHANGELOG}`]).catch(() => ''), version);
  const refused = versionProblems(version, { packaged, notes }, previous[0] ?? null, releases);
  if (!notes || refused.length > 0) throw new Error(`${tagOf(version)} is refused: ${refused.join('; ')}`);
  const blocked = await publicationProblems(version, target, releases, !notarize);
  if (blocked.length > 0 && notarize) throw new Error(`${tagOf(version)} cannot be published: ${blocked.join('; ')}`);
  return { version, notarize, target, notes, previous, blocked };
}

// The files of the version, checked as Sparkle will read them.
async function makeVersion(plan: Plan): Promise<Made> {
  const folder = outputFolder(plan.version);
  const archives = join(folder, 'archives');
  mkdirSync(archives);
  await downloadPrevious(plan.previous, archives);
  const key = plan.notarize ? OWNER_KEY : dryRunKey(folder);
  const app = await buildApp(plan.target, folder, plan.notarize, key.publicKey);
  const dmg = join(archives, `${PRODUCT_NAME}-${plan.version}.dmg`);
  await diskImage(app, dmg);
  if (plan.notarize) await notarizeDiskImage(dmg, plan.notarize);
  writeFileSync(dmg.replace(/\.dmg$/, '.html'), plan.notes.html);
  writeFileSync(join(folder, 'notes.md'), plan.notes.markdown);
  const appcast = await generateAppcast(archives, plan.version, key.args);
  const problems = appcastProblems(appcast, {
    version: plan.version,
    urlPrefix: downloadPrefix(plan.version),
    deltasFrom: plan.previous.map(buildNumber),
    folder: archives,
    publicKey: plan.notarize ? key.publicKey : null,
  });
  if (problems.length > 0) throw new Error(`The appcast is not ready: ${problems.join('; ')}`);
  return { folder, files: [...appcastPaths(appcast, archives), join(archives, 'appcast.xml')] };
}

async function publish(plan: Plan, made: Made): Promise<void> {
  const tag = tagOf(plan.version);
  say(`Publishing ${tag}: a draft first, checked, then published`);
  const notes = join(made.folder, 'notes.md');
  await publishRelease({
    tag,
    target: plan.target,
    title: `${PRODUCT_NAME} ${plan.version}`,
    notes,
    files: made.files,
  });
  await checkOnline(plan.version);
  console.log(`Published ${PRODUCT_NAME} ${plan.version}: ${RELEASES_URL}/tag/${tag}`);
}

// What makes the version wrong, dry run or not. `packaged` and `notes`: what package.json and CHANGELOG.md say at the
// commit built.
function versionProblems(
  version: string,
  { packaged, notes }: { packaged: string; notes: ReleaseNotes | null },
  latest: string | null,
  releases: Release[],
): string[] {
  if (!parseVersion(version)) return [`${version} is not a version like 1.2.3`];
  const problems: string[] = [];
  if (version !== packaged) {
    problems.push(`package.json says ${packaged}: the app takes its version there, bump it in a pull request`);
  }
  if (!notes) {
    problems.push(`${CHANGELOG} has no notes for ${version}: write them under "## ${version}" in that pull request`);
  }
  try {
    buildNumber(version);
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }
  if (releases.some((release) => release.tag === tagOf(version) && !release.draft)) {
    problems.push('it is already published');
  } else if (latest && compareVersions(version, latest) <= 0) {
    problems.push(`it is not newer than ${latest}, the latest version: Sparkle would not offer it`);
  }
  return problems;
}

// What stops a real run from publishing, which a dry run lists. A version is what main says: the commit it is built
// from, which its tag names, is the last of origin/main. A dry run does not fetch, and tells from what it has.
async function publicationProblems(
  version: string,
  target: string,
  releases: Release[],
  dryRun: boolean,
): Promise<string[]> {
  const tag = tagOf(version);
  const problems: string[] = [];
  if (releases.some((release) => release.tag === tag && release.draft)) {
    problems.push(`a draft of ${tag} waits on GitHub: delete it (gh release delete ${tag} --repo ${REPO} --yes)`);
  }
  if (!dryRun) await git(['fetch', '--quiet', 'origin', 'main']);
  if ((await git(['rev-parse', 'origin/main'])).trim() !== target) {
    problems.push(`the checkout is at ${target.slice(0, 7)}, not at origin/main: pull main first`);
  }
  return problems;
}

// The disk images of the previous versions, which the deltas update from.
async function downloadPrevious(versions: string[], archives: string): Promise<void> {
  for (const version of versions) {
    say(`Downloading ${PRODUCT_NAME} ${version}, to compute the update from it`);
    await downloadAssets(tagOf(version), `${PRODUCT_NAME}-${version}.dmg`, archives);
  }
}

// A dry run signs the updates with a key of its own, which its app carries: generate_appcast only signs, and only
// computes deltas, for an app that accepts the key. The previous versions carry the owner's: a dry run checks that
// each file is signed, a real run that the app accepts each signature.
function dryRunKey(folder: string): SigningKey {
  const { privateKey } = generateKeyPairSync('ed25519');
  const jwk = privateKey.export({ format: 'jwk' });
  const base64 = (text: string | undefined) => Buffer.from(text ?? '', 'base64url').toString('base64');
  const file = join(folder, DRY_RUN_KEY);
  writeFileSync(file, base64(jwk.d));
  return { publicKey: base64(jwk.x), args: ['--ed-key-file', file] };
}

// Into the folder the disk image shows, from a worktree of the commit alone: the checkout may move meanwhile (the
// owner's server pulls main into his), and its changes are not the version. Signed with the Developer ID, notarized
// and stapled by build-app; ad hoc in a dry run, with the key of the dry run.
async function buildApp(commit: string, folder: string, profile: string | null, publicKey: string): Promise<string> {
  const app = join(folder, 'disk', `${PRODUCT_NAME}.app`);
  const signing = profile ? ['--notarize', profile] : ['--adhoc', '--updates-key', publicKey];
  say(`Building ${PRODUCT_NAME}.app from ${commit.slice(0, 7)}, ${profile ? 'signed and notarized' : 'ad hoc'}`);
  const source = mkdtempSync(join(tmpdir(), 'stripbay-release-'));
  await git(['worktree', 'add', '--detach', '--quiet', source, commit]);
  try {
    await runLong([process.execPath, join(source, 'scripts/build-app.ts'), ...signing, '--out', app], source);
  } finally {
    await git(['worktree', 'remove', '--force', source]);
  }
  return app;
}

// The app and a link to /Applications to drop it on. LZMA: the smallest, which macOS reads since 10.15. The app
// goes once inside, and macOS forgets it: it carries the identifier of the owner's app, and a click on one of his
// notifications must not open it.
async function diskImage(app: string, dmg: string): Promise<void> {
  say(`Making ${basename(dmg)}`);
  const content = dirname(app);
  symlinkSync('/Applications', join(content, 'Applications'));
  const create = ['hdiutil', 'create', '-quiet', '-volname', PRODUCT_NAME, '-srcfolder', content, '-format', 'ULMO'];
  await runLong([...create, dmg], ROOT);
  await unregisterApp(app);
  rmSync(content, { recursive: true, force: true });
}

// The disk image too: Gatekeeper checks what people download, and the stapled ticket answers offline.
async function notarizeDiskImage(dmg: string, profile: string): Promise<void> {
  say(`Signing and notarizing ${basename(dmg)}`);
  await run(['codesign', '--force', '--sign', DEVELOPER_ID, '--timestamp', dmg], ROOT);
  await submitForNotarization(dmg, profile);
  await run(['xcrun', 'stapler', 'staple', dmg], ROOT);
  await run(['spctl', '--assess', '--type', 'open', '--context', 'context:primary-signature', dmg], ROOT);
}

// The feed of this version alone, its deltas from the previous ones, its notes inside. Each file is signed with the
// EdDSA key, which the keychain asks the owner to allow.
async function generateAppcast(archives: string, version: string, signing: string[]): Promise<Appcast> {
  say('Signing the update and computing its deltas');
  const generate = join(await sparkle(), 'bin', 'generate_appcast');
  const options = ['--download-url-prefix', downloadPrefix(version), '--full-release-notes-url', RELEASES_URL];
  const limits = ['--maximum-versions', '1', '--maximum-deltas', String(DELTAS)];
  const unpacked = unpackedCopies(archives);
  try {
    await runLong([generate, ...signing, ...options, ...limits, archives], ROOT);
  } finally {
    for (const copy of unpacked) rmSync(copy, { recursive: true, force: true });
  }
  return readAppcast(readFileSync(join(archives, 'appcast.xml'), 'utf8'));
}

// generate_appcast unpacks each disk image in a cache it never empties, 64 MB in a folder named after its SHA-256.
function unpackedCopies(archives: string): string[] {
  const cache = join(homedir(), 'Library/Caches/Sparkle_generate_appcast');
  const images = readdirSync(archives).filter((name) => name.endsWith('.dmg'));
  return images.map((name) => {
    const image = readFileSync(join(archives, name));
    return join(cache, new Bun.CryptoHasher('sha256').update(image).digest('hex'));
  });
}

// GitHub serves the latest release a moment after it is published.
async function checkOnline(version: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const feed = await fetch(FEED_URL).then(
      (response) => (response.ok ? response.text() : ''),
      () => '',
    );
    if (feed.includes(`<sparkle:shortVersionString>${version}<`)) return;
    await Bun.sleep(5_000);
  }
  throw new Error(`${tagOf(version)} is published, but ${FEED_URL} does not serve its appcast yet: check it`);
}

function printDryRun({ version, target, notes, blocked, previous }: Plan, { files, folder }: Made): void {
  const versionOfBuild = new Map(previous.map((old) => [buildNumber(old), old]));
  const lines = [
    `Dry run of ${PRODUCT_NAME} ${version}, from ${target.slice(0, 7)}: signed ad hoc and with a key of its own,`,
    'nothing went to Apple nor GitHub.',
    ...(blocked.length > 0 ? ['', 'A real run would refuse:', ...blocked.map((problem) => `  - ${problem}`)] : []),
    '',
    `${tagOf(version)} would be published as the latest release, with:`,
    ...files.map((file) => {
      const name = basename(file);
      const from = /^\D+\d+-(\d+)\.delta$/.exec(name)?.[1];
      const role = from ? `update from ${versionOfBuild.get(from) ?? `build ${from}`}` : roleOf(name);
      return `  ${name.padEnd(28)} ${size(file).padStart(9)}   ${role}`;
    }),
    '',
    'Its notes:',
    ...notes.markdown
      .trimEnd()
      .split('\n')
      .map((line) => (line ? `  ${line}` : '')),
    '',
    `Everything is in ${shortPath(folder)}.`,
  ];
  console.log(lines.join('\n'));
}

function shortPath(folder: string): string {
  const path = relative(process.cwd(), folder);
  return path.startsWith('..') ? folder : path || '.';
}

function roleOf(name: string): string {
  return name === 'appcast.xml' ? 'the feed Sparkle reads' : 'the app, to download';
}

// Newest first, the versions people may run.
function publishedVersions(releases: Release[]): string[] {
  const versions = releases
    .filter((release) => !release.draft && !release.prerelease)
    .map((release) => release.tag.replace(/^v/, ''))
    .filter((version) => parseVersion(version));
  return versions.sort((a, b) => compareVersions(b, a));
}

function compareVersions(a: string, b: string): number {
  const [x, y] = [parseVersion(a) ?? [], parseVersion(b) ?? []];
  const index = x.findIndex((part, i) => part !== y[i]);
  return index < 0 ? 0 : (x[index] ?? 0) - (y[index] ?? 0);
}

function parseVersion(version: string): number[] | null {
  return /^\d+\.\d+\.\d+$/.test(version) ? version.split('.').map(Number) : null;
}

function tagOf(version: string): string {
  return `v${version}`;
}

function downloadPrefix(version: string): string {
  return `${RELEASES_URL}/download/${tagOf(version)}/`;
}

// build/release-<version> is the script's own, made anew at each run. Another folder must be empty: it is not wiped.
function outputFolder(version: string): string {
  const folder = values.out ?? join(ROOT, 'build', `release-${version}`);
  if (!values.out) rmSync(folder, { recursive: true, force: true });
  if (existsSync(folder) && readdirSync(folder).length > 0) throw new Error(`${folder} is not empty`);
  mkdirSync(folder, { recursive: true });
  return folder;
}

function size(file: string): string {
  const bytes = statSync(file).size;
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}

async function git(args: string[]): Promise<string> {
  return run(['git', ...args], ROOT);
}

function say(text: string): void {
  console.log(`· ${text}`);
}

function failed(error: unknown): never {
  if (error instanceof CommandError) console.error(error.output);
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
