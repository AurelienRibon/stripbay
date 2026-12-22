#!/usr/bin/env bun
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appPlace, installDesktopApp } from '../src/desktop/app';
import { listenersOn, servesHome } from '../src/server/port';
import { ROOT, serverLog, spawnServer } from '../src/server/spawn';
import { run } from '../src/update/run';
import { DEMO_APPS } from './demo/tickets';

// A preview of this checkout for the owner to try before approving: demo data of its own, the UI built
// from this code, and a server on a port of its own that outlives the agent who started it.
//   bun scripts/preview.ts <name>          starts it (again) and prints its URL: put it on the ticket. The
//                                          page of a demo app is printed too, as one to look at or capture,
//                                          and on macOS the command that opens its Stripbay.app window
//   bun scripts/preview.ts <name> --empty  the same without an app, as on a first launch
//   bun scripts/preview.ts <name> --data   new data and server only, on the UI as last built and without
//                                          Stripbay.app: for a film shot again and again
//   bun scripts/preview.ts <name> --stop   stops it, and quits its Stripbay.app
// <name> is the ticket (bay-7). The preview never reaches GitHub, starts no real agent, follows no branch,
// notifies nobody.

const FIRST_PORT = 7900;
const PORTS = 100;
const STARTUP_TIMEOUT_MS = 10_000;

interface Preview {
  pid: number;
  port: number;
}

const [name, flag] = Bun.argv.slice(2);
if (!name || !/^[a-z0-9-]+$/i.test(name) || (flag && !['--stop', '--empty', '--data'].includes(flag))) {
  console.error('Usage: bun scripts/preview.ts <name> [--empty | --data | --stop]');
  process.exit(1);
}
const empty = flag === '--empty';
const dataOnly = flag === '--data';
const home = `/tmp/stripbay-preview-${name.toLowerCase()}`;
const stateFile = join(home, 'preview.json');

await stop();
if (flag === '--stop') console.log(`Preview ${name} stopped`);
else console.log(await start());

async function start(): Promise<string> {
  const bun = process.execPath;
  if (!dataOnly) await build(bun);
  await run([bun, 'scripts/seed-demo.ts', ...(empty ? ['--empty'] : [])], ROOT, { STRIPBAY_HOME: home }); // wipes the previous one
  const port = freePort();
  Object.assign(process.env, {
    STRIPBAY_GH: join(ROOT, 'scripts/demo/gh.ts'),
    STRIPBAY_CLAUDE: join(ROOT, 'scripts/demo/claude.ts'),
    CLAUDE_CONFIG_DIR: join(home, 'claude'),
    STRIPBAY_SELF_UPDATE: 'off',
    STRIPBAY_NOTIFY: 'off',
  });
  const pid = spawnServer(home, port);
  if (pid === undefined) throw new Error('The preview server did not start');
  const preview: Preview = { pid, port };
  writeFileSync(stateFile, JSON.stringify(preview));
  const url = `http://localhost:${port}`;
  if (!(await answers(url))) throw new Error(`The preview server did not answer, see ${serverLog(home)}`);
  return [`Preview: ${url}`, ...demoAppLine(url), ...(await desktopAppLine(port))].join('\n');
}

async function build(bun: string): Promise<void> {
  await run([bun, 'install', '--frozen-lockfile'], ROOT);
  await run([bun, 'install', '--frozen-lockfile'], join(ROOT, 'web'));
  await run([bun, 'run', 'build:web'], ROOT);
}

// Stripbay.app of the preview, on its server, under a name and an identifier of its own. macOS only.
async function desktopAppLine(port: number): Promise<string[]> {
  if (process.platform !== 'darwin' || dataOnly) return [];
  await installDesktopApp(home, port);
  return [`Window: open -a ${JSON.stringify(appPlace(home).bundle)}`];
}

function demoAppLine(url: string): string[] {
  const [app] = DEMO_APPS;
  return app && !empty ? [`Demo app: ${url}/a/${app.key}`] : [];
}

// Stripbay.app first: it would start the server again. Then the server on its port, which the app may have started
// since, and the one the preview started. Once this preview stopped, another may have taken its port or its pid:
// only a server of this home goes.
async function stop(): Promise<void> {
  Bun.spawnSync(['pkill', '-f', join(appPlace(home).bundle, 'Contents')]);
  if (!existsSync(stateFile)) return;
  const preview: Preview = JSON.parse(readFileSync(stateFile, 'utf8'));
  const listeners = await listenersOn(preview.port);
  for (const pid of new Set([...listeners.map((listener) => listener.pid), preview.pid])) {
    if (!(await servesHome(pid, home))) continue;
    try {
      process.kill(pid);
    } catch {
      // already gone
    }
  }
}

function freePort(): number {
  for (let port = FIRST_PORT; port < FIRST_PORT + PORTS; port++) {
    try {
      Bun.listen({ hostname: '127.0.0.1', port, socket: { data() {} } }).stop();
      return port;
    } catch {
      // taken, by another preview most likely
    }
  }
  throw new Error(`No free port from ${FIRST_PORT} to ${FIRST_PORT + PORTS - 1}`);
}

async function answers(url: string): Promise<boolean> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const up = await fetch(`${url}/api/apps`).then(
      (response) => response.ok,
      () => false,
    );
    if (up) return true;
    await Bun.sleep(100);
  }
  return false;
}
