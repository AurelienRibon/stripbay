import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { stripbayHome, stripbayPort } from '../core/config';
import { StripbayError } from '../core/errors';
import { appPlace, installDesktopApp, installedApp, type AppPlace } from '../desktop/app';
import { bootout, jobPid, loginAgentPlist, LOGIN_LABEL, plistPath } from '../service/launchd';
import { arg, expectPositionals, parseCommand } from './args';
import { usageOf } from './help';
import { isUp } from './server';

const WAIT_MS = 10_000;

// stripbay service install|uninstall|status [--label <label>]: Stripbay.app in the menu bar from login on, where it
// keeps the server running.
export async function service(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, { label: { type: 'string', default: LOGIN_LABEL } });
  expectPositionals('service', positionals, 1, 1);
  if (process.platform !== 'darwin') throw new StripbayError('invalid', 'stripbay service needs macOS (launchd)');
  const action = arg(positionals, 0);
  if (action === 'install') return install(values.label);
  if (action === 'uninstall') return uninstall(values.label);
  if (action === 'status') return status(values.label);
  throw new StripbayError('invalid', usageOf('service'));
}

// launchd reads the job at the next login. Stripbay.app goes to the menu bar now, unless it is there already. The
// app a server built stays as it is: it starts that server again, with the tools it was given.
async function install(label: string): Promise<string> {
  const port = stripbayPort();
  if (!installedApp(stripbayHome())) await installDesktopApp(stripbayHome(), port);
  const place = appPlace(stripbayHome());
  const path = plistPath(label);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, loginAgentPlist({ label, program: openInMenuBar(place) }));
  if (!appRuns(place)) Bun.spawn(openInMenuBar(place), { stdout: 'ignore', stderr: 'ignore' });
  const answering = await waitFor(() => isUp(port));
  const where = answering ? `http://localhost:${port} is up` : `the server does not answer yet`;
  return `Installed ${label}: ${where}. Stripbay.app opens in the menu bar at login and keeps the server running.`;
}

function uninstall(label: string): string {
  const path = plistPath(label);
  if (!existsSync(path)) return `${label} is not installed.`;
  if (jobPid(label) !== null) bootout(label);
  rmSync(path);
  return `Uninstalled ${label}: Stripbay.app no longer opens at login. Quit it from the menu bar to stop the server.`;
}

async function status(label: string): Promise<string> {
  const port = stripbayPort();
  return [
    `${label}: ${existsSync(plistPath(label)) ? 'installed, Stripbay.app opens at login' : 'not installed'}`,
    `Stripbay.app: ${appRuns(appPlace(stripbayHome())) ? 'running' : 'not running'}`,
    `http://localhost:${port}: ${(await isUp(port)) ? 'answering' : 'not answering'}`,
  ].join('\n');
}

// Without its window, and without taking the front.
function openInMenuBar(place: AppPlace): string[] {
  return ['/usr/bin/open', '-g', place.bundle, '--args', '--background'];
}

// Asking does not launch it.
function appRuns(place: AppPlace): boolean {
  const script = `application id "${place.identifier}" is running`;
  const result = Bun.spawnSync(['/usr/bin/osascript', '-e', script], { stdout: 'pipe', stderr: 'ignore' });
  return result.stdout.toString().trim() === 'true';
}

async function waitFor(check: () => Promise<boolean>): Promise<boolean> {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await Bun.sleep(200);
  }
  return false;
}
