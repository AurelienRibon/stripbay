import { askedPort, stripbayHome, stripbayPort } from '../core/config';
import { StripbayError } from '../core/errors';
import type { LoginState } from '../core/types';
import { appPlace, installDesktopApp, installedApp, openInMenuBar, type AppPlace } from '../desktop/app';
import { loginState, setOpenAtLogin } from '../desktop/login';
import { portToServe } from '../server/port';
import { arg, expectPositionals, parseCommand } from './args';
import { usageOf } from './help';
import { isUp } from './server';

const WAIT_MS = 10_000;
const APPROVAL = 'Allow Stripbay in System Settings → General → Login Items';
const STATE_LINES: Record<LoginState, string> = {
  on: 'on, Stripbay.app opens in the menu bar',
  approval: `waiting for you: ${APPROVAL}`,
  off: 'off',
};

// stripbay service install|uninstall|status: Stripbay.app in the menu bar from login on, where it keeps the server
// running.
export async function service(args: string[]): Promise<string> {
  const { positionals } = parseCommand(args, {});
  expectPositionals('service', positionals, 1, 1);
  if (process.platform !== 'darwin') throw new StripbayError('invalid', 'stripbay service needs macOS');
  const action = arg(positionals, 0);
  if (action === 'install') return install();
  if (action === 'uninstall') return uninstall();
  if (action === 'status') return status();
  throw new StripbayError('invalid', usageOf('service'));
}

// The app registers itself with macOS, then goes to the menu bar now, unless it is there already. The app a server
// built stays as it is: it starts that server again, with the tools it was given. A package is opened where it is.
async function install(): Promise<string> {
  const home = stripbayHome();
  if (!installedApp(home)) await installDesktopApp(home, await portToServe(home, askedPort()));
  const place = appPlace(home);
  const state = await setOpenAtLogin(place.bundle, true);
  if (!appRuns(place)) Bun.spawn(openInMenuBar(place.bundle), { stdout: 'ignore', stderr: 'ignore' });
  // On the port the app took for its server.
  const answering = await waitFor(() => isUp());
  const where = answering ? `http://localhost:${stripbayPort()} is up` : `the server does not answer yet`;
  if (state === 'approval') return `${where}. ${APPROVAL}, then Stripbay.app opens at login.`;
  return `Installed: ${where}. Stripbay.app opens at login, in the menu bar, and keeps the server running.`;
}

async function uninstall(): Promise<string> {
  const app = installedApp(stripbayHome());
  if (!app || (await loginState(app)) === 'off') return 'Stripbay.app does not open at login.';
  await setOpenAtLogin(app, false);
  return 'Uninstalled: Stripbay.app no longer opens at login. Quit it from the menu bar to stop the server.';
}

async function status(): Promise<string> {
  const port = stripbayPort();
  const app = installedApp(stripbayHome());
  const state = app ? await loginState(app) : 'off';
  return [
    `Open at login: ${state ? STATE_LINES[state] : 'Stripbay.app cannot tell, it is built from older sources'}`,
    `Stripbay.app: ${appRuns(appPlace(stripbayHome())) ? 'running' : 'not running'}`,
    `http://localhost:${port}: ${(await isUp(port)) ? 'answering' : 'not answering'}`,
  ].join('\n');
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
