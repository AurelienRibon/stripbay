#!/usr/bin/env bun
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appPlace, installDesktopApp } from '../src/desktop/app';
import { ROOT, serverLog, spawnServer } from '../src/server/spawn';
import { run } from '../src/update/run';
import { DEMO_APPS } from './demo/tickets';

// A preview of this checkout for the owner to try before approving: demo data of its own, the UI built
// from this code, and a server on a port of its own that outlives the agent who started it.
//   bun scripts/preview.ts <name>          starts it (again) and prints its URL: put it on the ticket. The
//                                          page of a demo app is printed too, as one to look at or capture,
//                                          and on macOS the command that opens its Stripbay.app window
//   bun scripts/preview.ts <name> --empty  the same without an app, as on a first launch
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
if (!name || !/^[a-z0-9-]+$/i.test(name) || (flag !== undefined && flag !== '--stop' && flag !== '--empty')) {
  console.error('Usage: bun scripts/preview.ts <name> [--empty | --stop]');
  process.exit(1);
}
const empty = flag === '--empty';
const home = `/tmp/stripbay-preview-${name.toLowerCase()}`;
const stateFile = join(home, 'preview.json');

await stop();
if (flag === '--stop') console.log(`Preview ${name} stopped`);
else console.log(await start());

async function start(): Promise<string> {
  const bun = process.execPath;
  await run([bun, 'install', '--frozen-lockfile'], ROOT);
  await run([bun, 'install', '--frozen-lockfile'], join(ROOT, 'web'));
  await run([bun, 'run', 'build:web'], ROOT);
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

// Stripbay.app of the preview, on its server, under a name and an identifier of its own. macOS only.
async function desktopAppLine(port: number): Promise<string[]> {
  if (process.platform !== 'darwin') return [];
  await installDesktopApp(home, port);
  return [`Window: open -a ${JSON.stringify(appPlace(home).bundle)}`];
}

function demoAppLine(url: string): string[] {
  const [app] = DEMO_APPS;
  return app && !empty ? [`Demo app: ${url}/a/${app.key}`] : [];
}

// Stripbay.app first: it would start the server again. Then the server it may have started since, and the one
// the preview started.
async function stop(): Promise<void> {
  Bun.spawnSync(['pkill', '-f', join(appPlace(home).bundle, 'Contents')]);
  if (!existsSync(stateFile)) return;
  const preview: Preview = JSON.parse(readFileSync(stateFile, 'utf8'));
  for (const pid of [await answeringPid(preview.port), preview.pid]) {
    try {
      if (pid) process.kill(pid);
    } catch {
      // already gone
    }
  }
}

async function answeringPid(port: number): Promise<number | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(500) });
    const health: unknown = await response.json();
    const answers = typeof health === 'object' && health !== null && 'pid' in health;
    return answers && typeof health.pid === 'number' ? health.pid : null;
  } catch {
    return null;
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
