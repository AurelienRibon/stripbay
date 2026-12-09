#!/usr/bin/env bun
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Embedded } from '../src/binary/embedded';
import { assembleApp, infoPlist, PACKAGED_BINARY, packagedBinary } from '../src/desktop/app';
import { BUNDLE_IDENTIFIER, PRODUCT_NAME } from '../src/desktop/product';
import { ROOT } from '../src/server/spawn';
import { plistXml, type PlistValue } from '../src/service/plist';
import { mainWorktree } from '../src/update/checkout';
import { CommandError, run } from '../src/update/run';

// Stripbay.app as people download it, for macOS on Apple Silicon: the app hosts the menu bar and the window, the
// binary of Stripbay in its Contents/Helpers runs the server and the CLI, with the UI and the skill inside.
//
//   bun run build:app                        signed with the Developer ID Application certificate of the keychain
//   bun run build:app --notarize <profile>   the same, then notarized by Apple (a notarytool keychain profile)
//   bun run build:app --adhoc                signed ad hoc, for tests and previews: no certificate, no Apple
//   bun run build:app --follow-main          the owner's app: it follows origin/main of this checkout, which git
//                                            rebuilds at each commit (bun scripts/run-from.ts app installs it)
//
// Writes build/Stripbay.app, or --out. Everything it is made of is built aside: web/dist, the UI the sources
// serve, stays as it is.

const BUN = process.execPath;
const WEB = join(ROOT, 'web');
const DEVELOPER_ID = 'Developer ID Application';

// The JavaScript engine of Bun writes the code it compiles into memory, which the hardened runtime forbids
// without these (https://bun.com/docs/guides/runtime/codesign-macos-executable).
const BINARY_ENTITLEMENTS = [
  'com.apple.security.cs.allow-jit',
  'com.apple.security.cs.allow-unsigned-executable-memory',
  'com.apple.security.cs.disable-executable-page-protection',
  'com.apple.security.cs.allow-dyld-environment-variables',
  'com.apple.security.cs.disable-library-validation',
];
// Dictation, in the window.
const APP_ENTITLEMENTS = ['com.apple.security.device.audio-input'];

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    adhoc: { type: 'boolean' },
    notarize: { type: 'string' },
    'follow-main': { type: 'boolean' },
  },
});
await main().catch(failed);

async function main(): Promise<void> {
  if (values.adhoc && values.notarize) throw new Error('--adhoc and --notarize do not go together');
  // Rebuilt at each commit, it keeps the permissions macOS gave it only under the owner's certificate. It is never
  // published: Apple has nothing to check.
  if (values['follow-main'] && (values.adhoc || values.notarize)) {
    throw new Error('--follow-main is signed with your Developer ID, and never notarized');
  }
  const checkout = values['follow-main'] ? await followedCheckout(ROOT) : null;
  const app = values.out ?? join(ROOT, 'build', `${PRODUCT_NAME}.app`);
  const identity = values.adhoc ? null : DEVELOPER_ID;
  const work = mkdtempSync(join(tmpdir(), 'stripbay-app-'));
  try {
    await buildApp(app, work, checkout);
    await sign(app, identity, Boolean(values.notarize), work);
    if (values.notarize) await notarize(app, values.notarize, work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const signed = values.notarize ? 'notarized' : identity ? 'signed' : 'ad hoc';
  console.log(`${app} (${await megabytes(app)} MB, ${signed})`);
}

// The commit is read first: a checkout that moves during the build gives an app that names the older one, and is
// rebuilt.
async function buildApp(app: string, work: string, checkout: string | null): Promise<void> {
  const built = await commitOf(ROOT);
  await run([BUN, 'install', '--frozen-lockfile'], ROOT);
  await run([BUN, 'install', '--frozen-lockfile'], WEB);
  const web = join(work, 'web');
  await run([BUN, '--bun', 'run', 'build', '--outDir', web, '--emptyOutDir'], WEB);
  const place = { bundle: app, identifier: BUNDLE_IDENTIFIER, name: PRODUCT_NAME };
  await assembleApp(app, infoPlist(place, { binary: PACKAGED_BINARY }));
  const entry = join(work, 'entry.ts');
  writeFileSync(entry, entrySource({ ...built, checkout }, web, webFiles(web)));
  // Stripbay runs in the folders of other projects: their .env and bunfig.toml are none of its business.
  const flags = ['--target=bun-darwin-arm64', '--no-compile-autoload-dotenv', '--no-compile-autoload-bunfig'];
  await run([BUN, 'build', '--compile', ...flags, entry, '--outfile', packagedBinary(app)], ROOT);
}

// From the inside out, each under the hardened runtime notarization asks for: the binary, then the app, whose
// signature seals the binary's. Ad hoc without an identity. Bun appends what the binary carries after its linker
// signed it: signed again, or macOS sees modified code. Notarization asks for Apple's timestamp too, the only
// part of the build that needs the network.
async function sign(app: string, identity: string | null, notarized: boolean, work: string): Promise<void> {
  const codesign = ['codesign', '--force', '--options', 'runtime', '--sign', identity ?? '-'];
  if (identity) codesign.push(notarized ? '--timestamp' : '--timestamp=none');
  const binary = packagedBinary(app);
  const binaryRights = entitlements(join(work, 'binary.entitlements'), BINARY_ENTITLEMENTS);
  await run([...codesign, '--identifier', `${BUNDLE_IDENTIFIER}.cli`, '--entitlements', binaryRights, binary], ROOT);
  await run([...codesign, '--entitlements', entitlements(join(work, 'app.entitlements'), APP_ENTITLEMENTS), app], ROOT);
  await run(['codesign', '--verify', '--deep', '--strict', app], ROOT);
}

// Apple checks the app and vouches for it, then its ticket is stapled to the app, for a Mac that checks offline.
// It takes minutes: no time limit, and notarytool says where it is.
async function notarize(app: string, profile: string, work: string): Promise<void> {
  const zip = join(work, `${PRODUCT_NAME}.zip`);
  await run(['ditto', '-c', '-k', '--keepParent', app, zip], ROOT);
  const submit = ['xcrun', 'notarytool', 'submit', zip, '--keychain-profile', profile, '--wait'];
  const submitted = JSON.parse(await waited([...submit, '--output-format', 'json'])) as { id: string; status: string };
  if (submitted.status !== 'Accepted') {
    const log = await waited(['xcrun', 'notarytool', 'log', submitted.id, '--keychain-profile', profile]);
    throw new Error(`Notarization ${submitted.status}:\n${log}`);
  }
  await run(['xcrun', 'stapler', 'staple', app], ROOT);
  await run(['spctl', '--assess', '--type', 'execute', app], ROOT);
}

// The entry of the binary: it registers the files it carries, then runs the CLI.
function entrySource(built: Omit<Embedded, 'web'>, web: string, files: string[]): string {
  const q = (text: string) => JSON.stringify(text);
  const webMap = files.map((file, index) => `${q(file)}: web${index}`).join(', ');
  const { commit, dirty, checkout } = built;
  return [
    '// Written by scripts/build-app.ts.',
    `import { embed } from ${q(join(ROOT, 'src/binary/embedded.ts'))};`,
    `import { runCli } from ${q(join(ROOT, 'src/cli/main.ts'))};`,
    ...files.map((file, index) => `import web${index} from ${q(join(web, file))} with { type: 'file' };`),
    '',
    `embed({ commit: ${q(commit)}, dirty: ${dirty}, checkout: ${checkout ? q(checkout) : 'null'}, web: { ${webMap} } });`,
    'runCli(Bun.argv.slice(2));',
    '',
  ].join('\n');
}

function webFiles(web: string): string[] {
  return [...new Bun.Glob('**/*').scanSync({ cwd: web, onlyFiles: true })].sort();
}

// Dirty when the checkout has changes to tracked files: the binary carries them, no commit names them.
async function commitOf(root: string): Promise<{ commit: string; dirty: boolean }> {
  const commit = (await run(['git', 'rev-parse', 'HEAD'], root)).trim();
  const changes = (await run(['git', 'status', '--porcelain', '--untracked-files=no'], root)).trim();
  return { commit, dirty: changes !== '' };
}

// The app follows the checkout it is built from: the main one (an agent's worktree never follows main), on main and
// clean, as the self-update leaves it. The app then carries what main says, and nothing else.
async function followedCheckout(root: string): Promise<string> {
  const checkout = await mainWorktree(root);
  if (!checkout) throw new Error(`--follow-main builds from the main checkout of Stripbay, not ${root}`);
  const branch = (await run(['git', 'branch', '--show-current'], root)).trim();
  if (branch !== 'main') throw new Error(`--follow-main builds from main, and ${root} is on ${branch || 'no branch'}`);
  if ((await commitOf(root)).dirty) throw new Error(`--follow-main builds what main says: ${root} has changes`);
  return checkout;
}

function entitlements(path: string, granted: string[]): string {
  const rights: Record<string, PlistValue> = Object.fromEntries(granted.map((right) => [right, true]));
  writeFileSync(path, plistXml(rights));
  return path;
}

// What a command printed, however long it takes. Rejects with all it wrote when it fails.
async function waited(command: string[]): Promise<string> {
  const child = Bun.spawn(command, { cwd: ROOT, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`${command.slice(0, 3).join(' ')} failed:\n${stdout}${stderr}`);
  return stdout;
}

// The reason on the last line, where the self-update reads it, after all the failed command said.
function failed(error: unknown): never {
  if (error instanceof CommandError) console.error(error.output);
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

async function megabytes(app: string): Promise<number> {
  const kilobytes = Number((await run(['du', '-sk', app], ROOT)).split('\t')[0]);
  return Math.round(kilobytes / 1024);
}
