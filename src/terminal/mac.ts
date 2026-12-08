import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { StripbayError } from '../core/errors';
import type { TerminalHost } from '../core/terminal';
import { TERMINAL_APP_NAMES, TERMINAL_APPS, type TerminalApp } from '../core/types';

// The terminals of a Mac, driven through AppleScript. The first time, macOS asks the owner to let Stripbay control
// the terminal: the request waits for the answer. Null elsewhere.
export function macTerminals(): TerminalHost | null {
  if (process.platform !== 'darwin') return null;
  return {
    installed: () => TERMINAL_APPS.filter((app) => BUNDLES[app].some((path) => existsSync(path))),
    open: (app, cwd, command) => osascript(app, [cwd, command]),
  };
}

// Long enough for the owner to answer the permission dialog of macOS.
const OPEN_TIMEOUT_MS = 60_000;

const BUNDLES: Record<TerminalApp, string[]> = {
  ghostty: ['/Applications/Ghostty.app', join(homedir(), 'Applications/Ghostty.app')],
  terminal: ['/System/Applications/Utilities/Terminal.app', '/Applications/Utilities/Terminal.app'],
};

// Each script runs on the folder and the command, as arguments: they never go inside the script.
// Ghostty types the command in a new tab of its front window, in the folder. Terminal opens a window, it has no
// tab to script; launched by the script, it runs the command in the window it starts with.
const SCRIPTS: Record<TerminalApp, string[]> = {
  ghostty: [
    'on run {workDir, typed}',
    '  tell application "Ghostty"',
    '    set config to new surface configuration',
    '    set initial working directory of config to workDir',
    '    set initial input of config to typed & linefeed',
    '    if (count of windows) > 0 then',
    '      new tab in front window with configuration config',
    '    else',
    '      new window with configuration config',
    '    end if',
    '    activate',
    '  end tell',
    'end run',
  ],
  terminal: [
    'on run {workDir, typed}',
    '  tell application "Terminal"',
    '    if running then',
    '      do script typed',
    '    else',
    '      activate',
    '      do script typed in window 1',
    '    end if',
    '    activate',
    '  end tell',
    'end run',
  ],
};

// What osascript says when the owner refused Stripbay the control of the app.
const NOT_ALLOWED = '(-1743)';

async function osascript(app: TerminalApp, args: string[]): Promise<void> {
  const child = Bun.spawn(['/usr/bin/osascript', ...SCRIPTS[app].flatMap((line) => ['-e', line]), ...args], {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
    timeout: OPEN_TIMEOUT_MS,
  });
  const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
  if (code === 0) return;
  const name = TERMINAL_APP_NAMES[app];
  if (stderr.includes(NOT_ALLOWED)) {
    throw new StripbayError(
      'failed',
      `macOS does not let Stripbay control ${name}: allow it in System Settings, Privacy & Security, Automation`,
    );
  }
  if (child.signalCode) throw new StripbayError('failed', `${name} did not answer in time`);
  throw new StripbayError('failed', `${name} did not open: ${stderr.trim() || `osascript failed with code ${code}`}`);
}
