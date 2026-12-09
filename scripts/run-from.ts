#!/usr/bin/env bun
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { commandLink, defaultHome, stripbayHome, stripbayPort } from '../src/core/config';
import { homePath } from '../src/core/stripbay-journal';
import type { UpdateStatus } from '../src/core/types';
import { appPlace, appStamp, hostedServer, installDesktopApp, openInMenuBar, packagedBinary } from '../src/desktop/app';
import { ROOT } from '../src/server/spawn';
import { appUpdateSteps } from '../src/update/app-update';
import { mainWorktree } from '../src/update/checkout';
import { run } from '../src/update/run';
import { updateSteps } from '../src/update/steps';

// Which Stripbay the owner runs, from the main checkout of it. Either way it follows origin/main by itself.
//
//   bun scripts/run-from.ts app       Stripbay.app built from this checkout (build:app --follow-main), the one people
//                                     download but signed by its owner and rebuilt at each commit of main
//   bun scripts/run-from.ts sources   the server runs the checkout with bun, and builds its own app
//
// Each one is proven to start before the switch. The app and its server stop for the time of it, the agents keep
// running. The stripbay command (~/.local/bin/stripbay) then runs the same code: the binary of the app, or
// bin/stripbay. On another Stripbay home ($STRIPBAY_HOME, a test), the app stays inside the home and the command
// as it is.

const STOP_TIMEOUT_MS = 10_000;
const START_TIMEOUT_MS = 60_000;

const target = Bun.argv[2];
if (target !== 'app' && target !== 'sources') {
  console.error('Usage: bun scripts/run-from.ts app|sources');
  process.exit(1);
}
const checkout = await mainWorktree(ROOT);
if (!checkout) throw new Error(`Run it from the main checkout of Stripbay: ${ROOT} is a worktree, never followed`);
const home = stripbayHome();
const port = stripbayPort();
const app = appPlace(home).bundle;
const stripbay = target === 'app' ? await runFromApp(checkout) : await runFromSources(checkout);
await openApp();
say(`Running from ${target}:`, (await run([stripbay, '--version'], home)).trim());

// The app in service is a package from now on: the stamp of what the sources built goes, so that they build theirs
// again on the way back.
async function runFromApp(checkout: string): Promise<string> {
  const steps = appUpdateSteps(checkout, app, home, async () => {});
  say('Building Stripbay.app from', checkout);
  say((await steps.build()).trim());
  await steps.preflight();
  await stopApp();
  await steps.swap();
  rmSync(appStamp(home), { force: true });
  return link(packagedBinary(app));
}

// The checkout was left to the app's builds, which build the UI aside: the UI the sources serve is built again.
async function runFromSources(checkout: string): Promise<string> {
  const steps = updateSteps(checkout, home, async () => {});
  say('Building the UI and checking the server of', checkout);
  await steps.install('root');
  await steps.install('web');
  await steps.buildWeb();
  await steps.preflight();
  await stopApp();
  rmSync(appStamp(home), { force: true });
  await installDesktopApp(home, port);
  return link(join(checkout, 'bin/stripbay'));
}

// The app goes first: it would start the server again.
async function stopApp(): Promise<void> {
  const host = join(app, 'Contents/MacOS/');
  const quit = Bun.spawnSync(['pkill', '-f', host]).exitCode === 0;
  await until(STOP_TIMEOUT_MS, async () => Bun.spawnSync(['pgrep', '-f', host]).exitCode !== 0);
  const pid = (await health())?.pid;
  if (pid) process.kill(pid, 'SIGTERM');
  if (!(await until(STOP_TIMEOUT_MS, async () => !(await health())))) throw new Error(`The server on ${port} goes on`);
  if (quit || pid) say(`Stopped ${[quit && 'the app', pid && `the server ${pid}`].filter(Boolean).join(' and ')}`);
}

// Returns the stripbay it links.
function link(stripbay: string): string {
  const command = commandLink();
  if (home !== defaultHome()) {
    say(homePath(command), 'left as it is, for the home', home);
    return stripbay;
  }
  mkdirSync(dirname(command), { recursive: true });
  rmSync(command, { force: true });
  symlinkSync(stripbay, command);
  say(homePath(command), '→', homePath(stripbay));
  return stripbay;
}

// In the menu bar, with the home and port of this run, which a package learns its server from. It starts the server.
async function openApp(): Promise<void> {
  const [open = '', ...args] = openInMenuBar(app, hostedServer(home, port).environment);
  await run([open, ...args], dirname(app));
  const checked = async () => {
    const answer = await health();
    return answer !== null && (answer.update === null || answer.update.checkedAt !== null);
  };
  if (!(await until(START_TIMEOUT_MS, checked))) {
    throw new Error(`The server does not answer on ${port}, see ${homePath(join(home, 'server.log'))}`);
  }
  const update = (await health())?.update;
  say('Self-update:', update ? `${update.state} on ${update.commit.slice(0, 7)}` : 'off');
}

// What GET /api/health says.
interface Health {
  pid: number;
  update: UpdateStatus | null;
}

async function health(): Promise<Health | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    return response.ok ? ((await response.json()) as Health) : null;
  } catch {
    return null;
  }
}

async function until(timeoutMs: number, done: () => Promise<boolean>): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await done()) return true;
    await Bun.sleep(200);
  }
  return false;
}

function say(...words: string[]): void {
  console.log(...words);
}
