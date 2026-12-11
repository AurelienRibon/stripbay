import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isUp } from '../src/cli/server';
import { DEFAULT_PORT, homePort, portFile, setHomePort, stripbayPort } from '../src/core/config';
import { openStore, type Store } from '../src/core/db';
import { listJournal } from '../src/core/stripbay-journal';
import { environmentDoctor } from '../src/doctor/checks';
import { startServer } from '../src/server/main';
import { portToServe, portUse, type Ports } from '../src/server/port';
import { runCli, tempDir } from './helpers';

const HOLD = `
  Bun.serve({ hostname: Bun.argv[2], port: Number(Bun.argv[3]), fetch: () => new Response('not Stripbay') });
  console.log('listening');
  await new Promise(() => {});
`;

// As the server of Stripbay listens: out of development, where Bun lets servers share a port unless told not to.
const SHARING = HOLD.replace('fetch:', 'development: false, fetch:');

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

describe('the port of a home', () => {
  test('is 7878 until the home moves, and the port asked for comes first', () => {
    const home = tempDir();
    expect(homePort(home)).toBe(DEFAULT_PORT);
    setHomePort(home, 7885);
    expect(homePort(home)).toBe(7885);
    withEnv({ STRIPBAY_HOME: home }, () => expect(stripbayPort()).toBe(7885));
    withEnv({ STRIPBAY_HOME: home, STRIPBAY_PORT: '7901' }, () => expect(stripbayPort()).toBe(7901));
    setHomePort(home, DEFAULT_PORT);
    expect(existsSync(portFile(home))).toBe(false);
  });

  test('a file that names no port leaves the home on 7878', () => {
    const home = tempDir();
    writeFileSync(portFile(home), 'not a port');
    expect(homePort(home)).toBe(DEFAULT_PORT);
  });
});

describe('who has a port', () => {
  test('nobody: it is free', async () => {
    const [port] = freePorts(1);
    expect(await portUse(tempDir(), port)).toEqual({ state: 'free' });
  });

  test('the server of the home, which another home sees as another program', async () => {
    const [port] = freePorts(1);
    const store = serving(port);
    expect(await portUse(store.home, port)).toEqual({ state: 'own' });
    const other = await portUse(tempDir(), port);
    expect(other).toEqual({ state: 'taken', by: { pid: process.pid, command: expect.any(String) } });
  });

  test('another program, on localhost in IPv4 or in IPv6 alone', async () => {
    const [v4, v6] = freePorts(2);
    const onV4 = await otherProgram('127.0.0.1', v4);
    const onV6 = await otherProgram('::1', v6!);
    expect(await portUse(tempDir(), v4)).toEqual({ state: 'taken', by: { pid: onV4, command: 'bun' } });
    expect(await portUse(tempDir(), v6!)).toEqual({ state: 'taken', by: { pid: onV6, command: 'bun' } });
  });
});

describe('the port a server starts on', () => {
  test('the usual one when it is free, or held by the server of the home: nothing is kept', async () => {
    const ports = freePorts(3);
    const home = tempDir();
    expect(await portToServe(home, null, ports)).toBe(ports[0]);
    const store = serving(ports[0]);
    expect(await portToServe(store.home, null, ports)).toBe(ports[0]);
    expect([home, store.home].map((moved) => existsSync(portFile(moved)))).toEqual([false, false]);
  });

  test('taken by another program: the first free one, written in the home and journaled once', async () => {
    const ports = freePorts(3);
    const [usual, spare, next] = ports;
    const pid = await otherProgram('::1', usual);
    await otherProgram('127.0.0.1', spare!);
    const home = tempDir();
    expect(await portToServe(home, null, ports)).toBe(next!);
    expect(await portToServe(home, null, ports)).toBe(next!);
    expect(homePort(home)).toBe(next!);
    const store = openStore(home);
    closing.push(() => store.db.close());
    const title = `Port ${usual} is used by bun (pid ${pid}): Stripbay serves on port ${next}`;
    expect(listJournal(store, { problemsOnly: true, limit: 5 })).toMatchObject([{ source: 'server', title, count: 1 }]);
  });

  test('the usual one again at the first start that finds it free: nothing is left in the home', async () => {
    const ports = freePorts(2);
    const home = tempDir();
    setHomePort(home, ports[1]!);
    expect(await portToServe(home, null, ports)).toBe(ports[0]);
    expect(existsSync(portFile(home))).toBe(false);
  });

  test('the one its server runs on, the usual port free again or not', async () => {
    const ports = freePorts(2);
    const store = serving(ports[1]!);
    setHomePort(store.home, ports[1]!);
    expect(await portToServe(store.home, null, ports)).toBe(ports[1]!);
    expect(homePort(store.home)).toBe(ports[1]!);
  });

  test('none left: it says so', async () => {
    const ports = freePorts(1);
    await otherProgram('127.0.0.1', ports[0]);
    await expect(portToServe(tempDir(), null, ports)).rejects.toThrow(/^Other programs use every port of Stripbay/);
  });

  test('a port asked for is that one or none: taken, the home does not move', async () => {
    const [free, taken] = freePorts(2);
    const pid = await otherProgram('::1', taken!);
    const home = tempDir();
    expect(await portToServe(home, free, freePorts(1))).toBe(free);
    await expect(portToServe(home, taken!, freePorts(1))).rejects.toThrow(
      `Port ${taken} is used by bun (pid ${pid}): Stripbay cannot serve on it`,
    );
    expect(existsSync(portFile(home))).toBe(false);
  });

  test('stripbay serve refuses a port another program listens on', async () => {
    const [port] = freePorts(1);
    const pid = await otherProgram('::1', port);
    const ran = await runCli(tempDir(), ['serve', '--plan'], { env: { STRIPBAY_PORT: String(port) } });
    expect(ran).toMatchObject({ code: 1, stdout: '' });
    expect(ran.stderr).toContain(`Port ${port} is used by bun (pid ${pid})`);
  });
});

describe('the port of a running server', () => {
  test('is its own: a second server of the home does not start beside it', async () => {
    const [port] = freePorts(1);
    await otherProgram('127.0.0.1', port, SHARING);
    // The store stays open: what the server started before it was refused keeps reading it.
    const store = openStore(tempDir());
    expect(() => startServer({ store, port })).toThrow(`Is port ${port} in use?`);
  });
});

describe('what answers on the port', () => {
  test('another program that answers every path is not the server', async () => {
    const [port] = freePorts(1);
    const other = Bun.serve({ hostname: '127.0.0.1', port, fetch: () => Response.json({ ok: true }) });
    closing.push(() => other.stop(true));
    expect(await isUp(port)).toBe(false);
  });
});

describe('the check of the machine', () => {
  test('the port of the server, and why when the home moved to it', async () => {
    const home = tempDir();
    const usual = await environmentDoctor(home, 7901)();
    expect(usual.checks.find((check) => check.id === 'port')).toEqual({
      id: 'port',
      name: 'Server port',
      state: 'ok',
      message: '7901',
      fix: null,
    });
    setHomePort(home, 7885);
    const moved = (await environmentDoctor(home)()).checks.find((check) => check.id === 'port');
    // 7878 belongs to whatever runs on the machine of the test: taken or free again, the home says where it is.
    expect(moved).toMatchObject({
      state: 'info',
      message: expect.stringMatching(/^7885(, as .+ uses 7878| until Stripbay starts again)/),
    });
  });
});

// A server of the home in this process: it holds its database and listens.
function serving(port: number): Store {
  const store = openStore(tempDir());
  const server = Bun.serve({ hostname: '127.0.0.1', port, fetch: () => new Response() });
  closing.push(() => server.stop(true));
  closing.push(() => store.db.close());
  return store;
}

// A program of its own that listens on the port. Returns its pid.
async function otherProgram(hostname: string, port: number, source = HOLD): Promise<number> {
  const script = join(tempDir(), 'hold.ts');
  writeFileSync(script, source);
  const child = Bun.spawn([process.execPath, script, hostname, String(port)], { stdout: 'pipe', stderr: 'inherit' });
  closing.push(async () => {
    child.kill();
    await child.exited;
  });
  await child.stdout.getReader().read();
  return child.pid;
}

function freePorts(count: number): Ports {
  const servers = Array.from({ length: count }, () => Bun.serve({ port: 0, fetch: () => new Response() }));
  const ports = servers.map((server) => server.port ?? 0);
  for (const server of servers) server.stop(true);
  const [first = 0, ...rest] = ports;
  return [first, ...rest];
}

function withEnv(env: Record<string, string>, run: () => void): void {
  const saved = Object.keys(env).map((name): [string, string | undefined] => [name, process.env[name]]);
  Object.assign(process.env, env);
  try {
    run();
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}
