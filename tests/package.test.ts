import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { version } from '../package.json';
import type { DoctorCheckId, DoctorReport } from '../src/core/types';
import { FEED_URL } from '../src/desktop/product';
import { ROOT } from '../src/server/spawn';
import { run } from '../src/update/run';
import { tempDir } from './helpers';

// Stripbay.app as people download it, signed ad hoc, alone in an empty folder, its binary run with an empty HOME and
// the PATH of a bare Mac: the CLI, the server and its UI work with nothing else on disk. Claude Code and gh stand in
// as /usr/bin/false: the test reaches no account.

const CAN_BUILD = process.platform === 'darwin' && process.arch === 'arm64' && Bun.which('swiftc') !== null;
const BUILD_TIMEOUT_MS = 5 * 60_000;
const STARTUP_TIMEOUT_MS = 10_000;

// A server to start, or the doctor's checks: slow on a busy machine.
const slowTest = (name: string, fn: () => Promise<void>) => test(name, fn, 30_000);

describe.skipIf(!CAN_BUILD)('Stripbay.app, the package', () => {
  const folder = tempDir();
  const home = tempDir();
  const app = join(folder, 'Stripbay.app');
  const stripbay = join(app, 'Contents/Helpers/stripbay');
  const port = freePort();

  beforeAll(async () => {
    await run([process.execPath, join(ROOT, 'scripts/build-app.ts'), '--adhoc', '--out', app], ROOT);
  }, BUILD_TIMEOUT_MS);

  // Running its binary registers the package with macOS under the identifier of the owner's app: a click on one of
  // his notifications could open this copy.
  afterAll(() => {
    Bun.spawnSync(['pkill', '-f', stripbay]);
    Bun.spawnSync([LSREGISTER, '-u', app]);
    rmSync(folder, { recursive: true, force: true });
  });

  test('is signed from the inside out, all under the hardened runtime notarization asks for', () => {
    expect(Bun.spawnSync(['codesign', '--verify', '--deep', '--strict', app]).exitCode).toBe(0);
    for (const code of [app, stripbay, join(app, 'Contents/Frameworks/Sparkle.framework')]) {
      expect(Bun.spawnSync(['codesign', '-d', '--verbose', code]).stderr.toString()).toMatch(
        /flags=\S*\(adhoc,runtime\)/,
      );
    }
  });

  test('carries the version of package.json, for macOS 13.3 on', () => {
    const plist = readFileSync(join(app, 'Contents/Info.plist'), 'utf8');
    expect(plist).toContain(`<key>CFBundleShortVersionString</key>\n    <string>${version}</string>`);
    expect(plist).toMatch(/<key>CFBundleVersion<\/key>\n {4}<string>\d+<\/string>/);
    expect(plist).toContain('<key>LSMinimumSystemVersion</key>\n    <string>13.3</string>');
    expect(plist).toContain('<key>StripbayBinary</key>\n    <string>Helpers/stripbay</string>');
  });

  test('updates itself with the Sparkle it carries, from the releases of Stripbay', () => {
    const plist = readFileSync(join(app, 'Contents/Info.plist'), 'utf8');
    expect(plist).toContain(`<key>SUFeedURL</key>\n    <string>${FEED_URL}</string>`);
    const linked = Bun.spawnSync(['otool', '-L', join(app, 'Contents/MacOS/Stripbay')]).stdout.toString();
    expect(linked).toContain('@rpath/Sparkle.framework/Versions/B/Sparkle');
  });

  test('says the commit it was built from', async () => {
    expect((await binary(['--version'])).stdout).toMatch(/^stripbay \d+\.\d+\.\d+ \([0-9a-f]{7,}(-dirty)?\)\n$/);
  });

  slowTest('setup installs the skill it carries and links the command, which the doctor then finds', async () => {
    expect(await doctorCheck('skill')).toMatchObject({ state: 'warning', fix: 'stripbay setup' });
    expect((await binary(['setup'])).code).toBe(0);
    const installed = readFileSync(join(home, '.claude/skills/stripbay/SKILL.md'), 'utf8');
    expect(installed).toBe(readFileSync(join(ROOT, 'skill/SKILL.md'), 'utf8'));
    expect(readlinkSync(join(home, '.local/bin/stripbay'))).toBe(realpathSync(stripbay));
    expect(await doctorCheck('skill')).toMatchObject({ state: 'ok' });
    expect(await doctorCheck('stripbay-path')).toMatchObject({
      message: expect.stringMatching(/^~\/.local\/bin is not in PATH/),
    });
  });

  test('loads its server and brings a database to its schema, the dry run of an update, and serves nothing', async () => {
    const other = join(tempDir(), 'home');
    expect(await binary(['serve', '--preflight'], { STRIPBAY_HOME: other })).toMatchObject({ code: 0, stdout: '' });
    expect(existsSync(join(other, 'stripbay.db'))).toBe(true);
  });

  test('tells the app how to run its server, from the home it makes', async () => {
    const plan = JSON.parse((await binary(['serve', '--plan'])).stdout);
    expect(plan).toMatchObject({ url: `http://localhost:${port}`, command: [realpathSync(stripbay), 'serve'] });
    expect(plan.log).toBe(join(home, '.stripbay/server.log'));
    expect(existsSync(join(home, '.stripbay'))).toBe(true);
  });

  test('asked for no port, plans its server on the one its home moved to', async () => {
    const other = tempDir();
    const moved = freePort();
    writeFileSync(join(other, 'port'), `${moved}\n`);
    const ran = await binary(['serve', '--plan'], { STRIPBAY_HOME: other, STRIPBAY_PORT: '' });
    expect(JSON.parse(ran.stdout)).toMatchObject({
      url: `http://localhost:${moved}`,
      environment: { STRIPBAY_PORT: String(moved) },
    });
  });

  slowTest('keeps tickets and serves them with its UI, the skill and the command put back as it starts', async () => {
    rmSync(join(home, '.claude/skills/stripbay'), { recursive: true });
    rmSync(join(home, '.local/bin/stripbay'));
    expect((await binary(['app', 'add', 'demo', '--name', 'Demo', '--prefix', 'DEMO'])).code).toBe(0);
    expect((await binary(['add', 'demo', 'First ticket'])).stdout).toStartWith('Created DEMO-1 ');

    const server = Bun.spawn([stripbay, 'serve'], { cwd: folder, env: binaryEnv(), stdout: 'pipe', stderr: 'pipe' });
    try {
      await answering(`http://localhost:${port}/`);
      const index = await (await fetch(`http://localhost:${port}/`)).text();
      expect(index).toContain('<div id="app"></div>');
      const script = /src="(\/assets\/[^"]+\.js)"/.exec(index)?.[1];
      const asset = await fetch(`http://localhost:${port}${script}`);
      expect([asset.status, asset.headers.get('content-type')]).toEqual([200, 'text/javascript;charset=utf-8']);
      expect(await (await fetch(`http://localhost:${port}/t/DEMO-1`)).text()).toBe(index);
      const tickets = await (await fetch(`http://localhost:${port}/api/tickets?open=1`)).json();
      expect(tickets).toMatchObject([{ id: 'DEMO-1', title: 'First ticket' }]);
      expect(existsSync(join(home, '.claude/skills/stripbay/SKILL.md'))).toBe(true);
      expect(readlinkSync(join(home, '.local/bin/stripbay'))).toBe(realpathSync(stripbay));
    } finally {
      server.kill();
      await server.exited;
    }
  });

  // `open` starts the server by running the binary again. A stand-in `open` keeps the app closed.
  slowTest('open starts a server of its own, and shows it in the app it is packaged in', async () => {
    const bin = tempDir();
    writeFileSync(join(bin, 'open'), '#!/bin/sh\nexit 0\n');
    chmodSync(join(bin, 'open'), 0o755);
    const opened = await binary(['open'], { PATH: `${bin}:${BARE_PATH}` });
    expect(opened.stdout).toBe(`Opened http://localhost:${port}/ in Stripbay.app\n`);
    expect((await fetch(`http://localhost:${port}/api/apps`)).status).toBe(200);
    Bun.spawnSync(['pkill', '-f', stripbay]);
  });

  // The owner's command may link to the owner's own app: a package tried on another home does not take it over.
  test('leaves the command alone when it runs on another home', async () => {
    const command = join(home, '.local/bin/stripbay');
    const owners = '/Applications/Stripbay.app/Contents/Helpers/stripbay';
    rmSync(command);
    symlinkSync(owners, command);
    const setup = await binary(['setup'], { STRIPBAY_HOME: join(tempDir(), 'other') });
    expect(setup.stdout).toContain('Command: ~/.local/bin/stripbay left as it is, for the home ');
    expect(readlinkSync(command)).toBe(owners);
  });

  test('writes nothing next to itself, nor inside', () => {
    expect(readdirSync(folder)).toEqual(['Stripbay.app']);
    expect(Bun.spawnSync(['codesign', '--verify', '--deep', '--strict', app]).exitCode).toBe(0);
  });

  async function doctorCheck(id: DoctorCheckId) {
    const report: DoctorReport = JSON.parse((await binary(['doctor', '--json'])).stdout);
    return report.checks.find((check) => check.id === id);
  }

  async function binary(args: string[], env: Record<string, string> = {}) {
    const child = Bun.spawn([stripbay, ...args], { cwd: folder, env: binaryEnv(env), stdout: 'pipe', stderr: 'pipe' });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { stdout, stderr, code };
  }

  function binaryEnv(env: Record<string, string> = {}): Record<string, string> {
    const stand = { STRIPBAY_CLAUDE: '/usr/bin/false', STRIPBAY_GH: '/usr/bin/false', STRIPBAY_NOTIFY: 'off' };
    return { HOME: home, PATH: BARE_PATH, STRIPBAY_PORT: String(port), ...stand, ...env };
  }
});

const BARE_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

function freePort(): number {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = server.port ?? 0;
  server.stop(true);
  return port;
}

async function answering(url: string): Promise<void> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (
      await fetch(url).then(
        () => true,
        () => false,
      )
    )
      return;
    await Bun.sleep(100);
  }
  throw new Error(`${url} does not answer`);
}
