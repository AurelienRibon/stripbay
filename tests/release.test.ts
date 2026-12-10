import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RELEASES_URL, REPO, REPO_URL } from '../src/desktop/product';
import { appcastProblems, readAppcast, type Expected } from '../src/release/appcast';
import { CHANGELOG, releaseNotes, type ReleaseNotes } from '../src/release/notes';
import { publishRelease } from '../src/release/publish';
import { ROOT } from '../src/server/spawn';
import type { FakeGitHub, FakeRelease } from './fixtures/gh-releases';
import { tempDir } from './helpers';

// The release of a version: its notes, the checks of its appcast, its publication through a stand-in gh, and a dry
// run of scripts/release.ts from start to end. Nothing reaches GitHub nor Apple.

const FAKE_GH = join(ROOT, 'tests/fixtures/gh-releases.ts');
const CAN_BUILD = process.platform === 'darwin' && process.arch === 'arm64' && Bun.which('swiftc') !== null;
const DRY_RUN_TIMEOUT_MS = 5 * 60_000;
// The version of the last commit, which the release builds and checks: changes not committed are no version.
const version: string = JSON.parse(committed('package.json')).version;
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

describe('releaseNotes', () => {
  const changelog = [
    '# Changelog',
    '',
    '## 0.2.0',
    '',
    'A welcome page <em>for</em> newcomers.',
    '',
    '### Fixes',
    '',
    '- Tell the answer apart from earlier comments (#256), see `stripbay show`.',
    '',
    '## 0.1.0',
    '',
    'The first release.',
    '',
    '## 0.0.1',
    '',
  ].join('\n');

  test('takes the section of the version in CHANGELOG.md, up to the next version', () => {
    const notes = releaseNotes(changelog, '0.2.0');
    expect(notes?.markdown).toBe(
      [
        'A welcome page <em>for</em> newcomers.',
        '',
        '### Fixes',
        '',
        '- Tell the answer apart from earlier comments (#256), see `stripbay show`.',
        '',
      ].join('\n'),
    );
    expect(releaseNotes(changelog, '0.1.0')?.markdown).toBe('The first release.\n');
  });

  test('renders it in HTML for Sparkle, each pull request linked', () => {
    expect(releaseNotes(changelog, '0.2.0')?.html).toBe(
      [
        '<p>A welcome page <em>for</em> newcomers.</p>',
        '<h3>Fixes</h3>',
        '<ul>',
        `<li>Tell the answer apart from earlier comments (<a href="${REPO_URL}/pull/256">#256</a>), see <code>stripbay show</code>.</li>`,
        '</ul>',
        '',
      ].join('\n'),
    );
  });

  test('has nothing for a version without a section, or an empty one', () => {
    expect(releaseNotes(changelog, '0.3.0')).toBeNull();
    expect(releaseNotes(changelog, '0.0.1')).toBeNull();
    expect(releaseNotes('', '0.2.0')).toBeNull();
  });
});

describe('appcastProblems', () => {
  const folder = tempDir();
  const key = keyPair();
  const prefix = `${RELEASES_URL}/download/v0.2.0/`;
  const expected: Expected = {
    version: '0.2.0',
    urlPrefix: prefix,
    deltasFrom: ['100'],
    folder,
    publicKey: key.publicKey,
  };
  writeFileSync(join(folder, 'Stripbay-0.2.0.dmg'), 'the disk image');
  writeFileSync(join(folder, 'Stripbay200-100.delta'), 'the delta');

  test('finds nothing in an appcast ready to go online', () => {
    expect(appcastProblems(readAppcast(appcast()), expected)).toEqual([]);
  });

  test('refuses a file signed with another key, or not signed, which the owner checks', () => {
    const other = keyPair();
    expect(appcastProblems(readAppcast(appcast({ deltaKey: other.privateKey })), expected)).toEqual([
      'Stripbay200-100.delta has a signature the key of the app refuses',
    ]);
    expect(appcastProblems(readAppcast(appcast({ deltaKey: null })), expected)).toEqual([
      'Stripbay200-100.delta is not signed: the EdDSA key does not match the one of the app',
    ]);
    expect(
      appcastProblems(readAppcast(appcast({ deltaKey: other.privateKey })), { ...expected, publicKey: null }),
    ).toEqual([]);
  });

  test('refuses a missing delta, a file served elsewhere or of another size, and another version', () => {
    const problems = appcastProblems(readAppcast(appcast({ prefix: 'https://elsewhere/', version: '0.1.9' })), {
      ...expected,
      deltasFrom: ['100', '99'],
    });
    expect(problems).toEqual([
      'the appcast lists 0.1.9, not 0.2.0 alone',
      'no delta from build 99: its users would download the whole app',
      `Stripbay-0.2.0.dmg is not served from ${prefix}`,
      `Stripbay200-100.delta is not served from ${prefix}`,
    ]);
    const before = readAppcast(appcast());
    writeFileSync(join(folder, 'Stripbay200-100.delta'), 'another delta');
    expect(appcastProblems(before, expected)).toEqual(['Stripbay200-100.delta is not the size the appcast gives']);
    writeFileSync(join(folder, 'Stripbay200-100.delta'), 'the delta');
  });

  // As Sparkle's generate_appcast writes it, signatures computed here.
  function appcast(options: { deltaKey?: KeyObject | null; prefix?: string; version?: string } = {}): string {
    const { deltaKey = key.privateKey, version = '0.2.0' } = options;
    const url = options.prefix ?? prefix;
    const enclosure = (name: string, signingKey: KeyObject | null, from: string | null) => {
      const data = readFileSync(join(folder, name));
      const delta = from ? ` sparkle:deltaFrom="${from}"` : '';
      const signature = signingKey ? ` sparkle:edSignature="${sign(null, data, signingKey).toString('base64')}"` : '';
      return `<enclosure url="${url}${name}"${delta} length="${data.length}" type="application/octet-stream"${signature}/>`;
    };
    return [
      '<rss xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle" version="2.0"><channel><item>',
      `<sparkle:version>200</sparkle:version><sparkle:shortVersionString>${version}</sparkle:shortVersionString>`,
      enclosure('Stripbay-0.2.0.dmg', key.privateKey, null),
      `<sparkle:deltas>${enclosure('Stripbay200-100.delta', deltaKey, '100')}</sparkle:deltas>`,
      '</item></channel></rss>',
    ].join('\n');
  }
});

describe('publishRelease', () => {
  let github: ReturnType<typeof fakeGitHub>;
  const folder = tempDir();
  const files = ['Stripbay-0.2.0.dmg', 'Stripbay200-100.delta', 'appcast.xml'].map((name) => join(folder, name));
  for (const file of files) writeFileSync(file, `content of ${file}`);
  writeFileSync(join(folder, 'notes.md'), '## Features\n');
  const release = { tag: 'v0.2.0', target: 'f'.repeat(40), title: 'Stripbay 0.2.0', notes: join(folder, 'notes.md') };

  beforeEach(() => {
    github = fakeGitHub([published('v0.1.0', 'e'.repeat(40))]);
    process.env.STRIPBAY_GH = FAKE_GH;
    process.env.GH_RELEASES = github.file;
  });
  afterEach(() => {
    delete process.env.STRIPBAY_GH;
    delete process.env.GH_RELEASES;
  });

  test('publishes the draft as the latest release once each file is whole on GitHub', async () => {
    await publishRelease({ ...release, files });
    const [latest, previous] = github.state().releases;
    expect(latest).toMatchObject({ tag: 'v0.2.0', draft: false, latest: true, commit: release.target });
    expect(latest?.notes).toBe('## Features\n');
    expect(previous).toMatchObject({ tag: 'v0.1.0', latest: false });
    expect(github.assets('v0.2.0')).toEqual(['Stripbay-0.2.0.dmg', 'Stripbay200-100.delta', 'appcast.xml']);
    expect(github.state().calls.map((call) => call.slice(0, 2).join(' '))).toEqual([
      'release create',
      'release view',
      'release edit',
    ]);
  });

  test('deletes the draft when a file did not arrive: latest/download/appcast.xml stays the previous one', async () => {
    github.lose('appcast.xml');
    await expect(publishRelease({ ...release, files })).rejects.toThrow(
      'The draft of v0.2.0 is not ready: appcast.xml is missing',
    );
    expect(github.state().calls.at(-1)?.slice(0, 3)).toEqual(['release', 'delete', 'v0.2.0']);
    expect(github.state().releases.map((one) => [one.tag, one.latest])).toEqual([['v0.1.0', true]]);
    expect(existsSync(github.assetsFolder('v0.2.0'))).toBe(false);
  });
});

describe('scripts/release.ts', () => {
  test('refuses a version which is not the one of package.json, published already or not newer', async () => {
    const github = fakeGitHub([published('v9.0.0', 'e'.repeat(40)), published(`v${version}`, 'd'.repeat(40))]);
    expect((await release(github, ['--dry-run'])).stderr).toContain('Usage: bun scripts/release.ts <version>');
    expect((await release(github, ['1.2', '--dry-run'])).stderr).toContain('1.2 is not a version like 1.2.3');
    const other = await release(github, ['8.0.0', '--dry-run']);
    expect(other.stderr).toContain(`v8.0.0 is refused: package.json says ${version}: the app takes its version there`);
    expect(other.stderr).toContain('it is not newer than 9.0.0, the latest version: Sparkle would not offer it');
    expect(other.stderr).toContain(`${CHANGELOG} has no notes for 8.0.0: write them under "## 8.0.0"`);
    const again = await release(github, [version, '--notarize', 'profile']);
    expect(again.code).toBe(1);
    expect(again.stderr).toContain(`v${version} is refused: it is already published`);
    expect(github.state().calls.map((call) => call.slice(0, 2).join(' '))).toEqual(Array(3).fill('release list'));
  });
});

// The first version: a dry run of a later one also downloads the disk images of the previous versions and computes a
// delta from each, half a minute more for a check before each commit. appcastProblems covers the deltas, and the
// owner dry-runs each version before he publishes it. The dry run builds the app from the commit, in a worktree.
describe.skipIf(!CAN_BUILD)('scripts/release.ts --dry-run', () => {
  const out = tempDir();
  let github: ReturnType<typeof fakeGitHub>;
  let result: { code: number; stdout: string; stderr: string };

  beforeAll(async () => {
    github = fakeGitHub([{ ...published(`v${version}`, 'd'.repeat(40)), draft: true, latest: false }]);
    result = await release(github, [version, '--dry-run', '--out', out]);
  }, DRY_RUN_TIMEOUT_MS);

  test('shows what would be published, and what a real run would refuse', () => {
    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(result.stdout).toMatch(new RegExp(`Stripbay-${version}\\.dmg +[\\d.]+ MB   the app, to download`));
    expect(result.stdout).toMatch(/appcast\.xml +[\d.]+ KB {3}the feed Sparkle reads/);
    expect(result.stdout).toContain(`  - a draft of v${version} waits on GitHub: delete it (gh release delete`);
    const notes = committedNotes().markdown;
    const printed = notes.trimEnd().replace(/^(?=.)/gm, '  ');
    expect(result.stdout).toContain(`Its notes:\n${printed}\n\nEverything is in`);
    expect(readFileSync(join(out, 'notes.md'), 'utf8')).toBe(notes);
  });

  test('leaves an appcast of this version alone, its disk image signed and served by its release', () => {
    const xml = readFileSync(join(out, 'archives/appcast.xml'), 'utf8');
    const prefix = `${RELEASES_URL}/download/v${version}/`;
    const expected = { version, urlPrefix: prefix, deltasFrom: [], folder: join(out, 'archives'), publicKey: null };
    expect(appcastProblems(readAppcast(xml), expected)).toEqual([]);
    expect(readAppcast(xml).files.map((file) => file.url)).toEqual([`${prefix}Stripbay-${version}.dmg`]);
    expect(xml).toContain(committedNotes().html.trim());
  });

  test('only reads from GitHub, and leaves the draft it found', () => {
    expect(github.state().calls.map((call) => call.slice(0, 2).join(' '))).toEqual(['release list']);
    expect(github.state().releases.map((one) => [one.tag, one.draft])).toEqual([[`v${version}`, true]]);
  });

  // Built, the app was registered with macOS under the identifier of the owner's app.
  test('keeps the app inside the disk image only', () => {
    expect(existsSync(join(out, 'disk'))).toBe(false);
    const registered = Bun.spawnSync([LSREGISTER, '-dump']).stdout.toString();
    expect(registered).not.toContain(join(out, 'disk'));
  });
});

function fakeGitHub(releases: FakeRelease[]) {
  const dir = tempDir();
  const file = join(dir, 'github.json');
  const write = (state: FakeGitHub) => writeFileSync(file, JSON.stringify(state));
  write({ repo: REPO, releases, lost: null, calls: [] });
  const state = (): FakeGitHub => JSON.parse(readFileSync(file, 'utf8'));
  const assetsFolder = (tag: string) => join(dir, 'assets', tag);
  return {
    file,
    state,
    assetsFolder,
    assets: (tag: string) => [...new Bun.Glob('*').scanSync(assetsFolder(tag))].sort(),
    lose: (name: string) => write({ ...state(), lost: name }),
  };
}

function published(tag: string, commit: string): FakeRelease {
  return { tag, draft: false, prerelease: false, latest: true, commit, notes: '' };
}

async function release(github: ReturnType<typeof fakeGitHub>, args: string[]) {
  const env = { ...process.env, STRIPBAY_GH: FAKE_GH, GH_RELEASES: github.file };
  const child = Bun.spawn([process.execPath, join(ROOT, 'scripts/release.ts'), ...args], {
    cwd: ROOT,
    env,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout, stderr };
}

// The public key in Sparkle's format: raw, in base64.
function keyPair(): { privateKey: KeyObject; publicKey: string } {
  const { privateKey } = generateKeyPairSync('ed25519');
  const x = privateKey.export({ format: 'jwk' }).x ?? '';
  return { privateKey, publicKey: Buffer.from(x, 'base64url').toString('base64') };
}

// The notes of the version at the last commit, which the release publishes.
function committedNotes(): ReleaseNotes {
  const notes = releaseNotes(committed(CHANGELOG), version);
  if (!notes) throw new Error(`${CHANGELOG} has no notes for ${version} at the last commit`);
  return notes;
}

function committed(path: string): string {
  return Bun.spawnSync(['git', 'show', `HEAD:${path}`], { cwd: ROOT }).stdout.toString();
}
