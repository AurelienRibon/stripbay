import { join } from 'node:path';
import { StripbayError } from '../core/errors';
import { appExecutable, LOGIN_ITEM_KEY } from './app';

// Whether Stripbay.app opens at login. Only the app can tell and change it (`Stripbay --open-at-login`): macOS then
// lists it under its name and icon in Login Items, and opens it in the menu bar, without its window.
//
//   on         it opens at login
//   approval   macOS waits for the owner to allow it, in System Settings → General → Login Items
//   off
export type LoginState = 'on' | 'approval' | 'off';

// Login Items, in System Settings.
export const LOGIN_ITEMS_SETTINGS = 'x-apple.systempreferences:com.apple.LoginItems-Settings.extension';

const STATES: LoginState[] = ['on', 'approval', 'off'];
const TIMEOUT_MS = 10_000;

// Null when the app cannot tell.
export async function loginState(bundle: string): Promise<LoginState | null> {
  return answers(bundle) ? await askApp(bundle, []) : null;
}

export async function setOpenAtLogin(bundle: string, on: boolean): Promise<LoginState> {
  if (!answers(bundle)) {
    throw new StripbayError('conflict', `${bundle} cannot open at login: it is built from older sources`);
  }
  return askApp(bundle, [on ? 'on' : 'off']);
}

// An app built before it could answer would open instead.
function answers(bundle: string): boolean {
  const read = ['/usr/bin/plutil', '-extract', LOGIN_ITEM_KEY, 'raw', join(bundle, 'Contents/Info.plist')];
  const result = Bun.spawnSync(read, { stdout: 'pipe', stderr: 'ignore' });
  return result.exitCode === 0 && result.stdout.toString().trim() === 'true';
}

async function askApp(bundle: string, change: string[]): Promise<LoginState> {
  const child = Bun.spawn([appExecutable(bundle), '--open-at-login', ...change], {
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: TIMEOUT_MS,
  });
  const [said, failure, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const state = STATES.find((known) => known === said.trim());
  if (code === 0 && state) return state;
  const asked = change.length ? `turn opening at login ${change[0]}` : 'tell whether it opens at login';
  throw new StripbayError('failed', `Stripbay.app could not ${asked}: ${failure.trim() || said.trim()}`);
}
