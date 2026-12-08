import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { chmodSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DoctorReport } from '../src/core/types';
import { ROOT } from '../src/server/spawn';
import { run } from '../src/update/run';
import { tempDir } from './helpers';

// Stripbay compiled into one executable, copied alone into an empty folder and run with an empty HOME and the PATH
// of a bare Mac: the CLI, the server and its UI work with nothing else on disk. Claude Code and gh stand in as
// /usr/bin/false: the test reaches no account.

const CAN_BUILD = process.platform === 'darwin' && process.arch === 'arm64' && Bun.which('swiftc') !== null;
const BUILD_TIMEOUT_MS = 5 * 60_000;
const STARTUP_TIMEOUT_MS = 10_000;

// A server to start, or the doctor's checks: slow on a busy machine.
const slowTest = (name: string, fn: () => Promise<void>) => test(name, fn, 30_000);

describe.skipIf(!CAN_BUILD)('the binary', () => {
  const folder = tempDir();
  const home = tempDir();
  const stripbay = join(folder, 'stripbay');
  const port = freePort();

  beforeAll(async () => {
    await run([process.execPath, join(ROOT, 'scripts/build-bin.ts'), '--out', stripbay], ROOT);
  }, BUILD_TIMEOUT_MS);

  afterAll(() => {
    Bun.spawnSync(['pkill', '-f', stripbay]);
  });

  test('is signed, as macOS requires of what it runs', async () => {
    expect(Bun.spawnSync(['codesign', '--verify', stripbay]).exitCode).toBe(0);
  });

  test('says the commit it was built from', async () => {
    expect((await binary(['--version'])).stdout).toMatch(/^stripbay \d+\.\d+\.\d+ \([0-9a-f]{7,}(-dirty)?\)\n$/);
  });

  slowTest('keeps tickets and serves them with its UI', async () => {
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
    } finally {
      server.kill();
      await server.exited;
    }
  });

  slowTest('setup installs the skill it carries, which the doctor then finds up to date', async () => {
    const skillCheck = async () => {
      const report: DoctorReport = JSON.parse((await binary(['doctor', '--json'])).stdout);
      return report.checks.find((check) => check.id === 'skill');
    };
    expect(await skillCheck()).toMatchObject({ state: 'warning', fix: 'stripbay setup' });
    expect((await binary(['setup'])).code).toBe(0);
    const installed = readFileSync(join(home, '.claude/skills/stripbay/SKILL.md'), 'utf8');
    expect(installed).toBe(readFileSync(join(ROOT, 'skill/SKILL.md'), 'utf8'));
    expect(await skillCheck()).toMatchObject({ state: 'ok' });
  });

  // `open` starts the server by running the binary again. A stand-in `open` keeps the browser closed.
  slowTest('open starts a server of its own', async () => {
    const bin = tempDir();
    writeFileSync(join(bin, 'open'), '#!/bin/sh\nexit 0\n');
    chmodSync(join(bin, 'open'), 0o755);
    const opened = await binary(['open'], { PATH: `${bin}:${BARE_PATH}` });
    expect(opened.stdout).toBe(`Opened http://localhost:${port}/\n`);
    expect((await fetch(`http://localhost:${port}/api/apps`)).status).toBe(200);
    Bun.spawnSync(['pkill', '-f', stripbay]);
  });

  test('writes nothing next to itself', () => {
    expect(readdirSync(folder)).toEqual(['stripbay']);
  });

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
