import { appFolder, getApp } from './apps';
import type { Store } from './db';
import { StripbayError } from './errors';
import type { AgentLauncher } from './launch';
import { journalRepository } from './new-repository';
import { shellQuote } from './resume-rules';
import { homePath } from './stripbay-journal';
import { terminalSettings, type TerminalHost } from './terminal';
import type { App, AppSetup, TerminalApp } from './types';

// What the owner has left to do before an agent can start in an app: give it a folder, then have Claude Code trust it.

// Whether Claude Code starts agents in a folder. `home`: the home folder, which it never trusts for good.
export type FolderTrust = 'trusted' | 'untrusted' | 'home';

// Null when an agent can start. `before` stands while Claude Code cannot tell. A folder gone since the app was made (a
// disk unplugged) is told at the launch: nothing here brings it back.
export async function appSetup(
  app: App,
  launcher: AgentLauncher,
  before: AppSetup | null = null,
): Promise<AppSetup | null> {
  if (!app.paths.length) return { left: 'folder', folder: null };
  const folder = appFolder(app);
  if (!folder) return null;
  const trust = await launcher.trust(folder);
  if (trust === null) return before;
  if (trust === 'trusted') return null;
  return { left: trust === 'home' ? 'project-folder' : 'trust', folder: homePath(folder) };
}

// Opens the terminal chosen in Settings on Claude Code in the folder of the app, where it asks the owner whether he
// trusts it. The folder is made a repository first, as a launch would: Claude Code trusts the two apart, and may not
// ask for a plain folder. Returns the terminal it opened.
export async function openToTrust(
  store: Store,
  launcher: AgentLauncher,
  host: TerminalHost | null,
  ref: string,
): Promise<TerminalApp> {
  const app = getApp(store, ref);
  const folder = appFolder(app);
  if (!folder) throw new StripbayError('invalid', `The app "${app.key}" has no folder on this machine`);
  const terminal = terminalSettings(store.home, host).chosen;
  if (!host || !terminal) throw new StripbayError('invalid', 'Stripbay opens no terminal on this machine');
  const repository = await launcher.repository(folder);
  if (repository) journalRepository(store, null, repository);
  await host.open(terminal, folder, trustCommand(folder));
  return terminal;
}

// The stand-in of a demo asks in the place of Claude Code, for the config of the demo.
function trustCommand(folder: string): string {
  const { STRIPBAY_CLAUDE: standIn, CLAUDE_CONFIG_DIR: config } = process.env;
  const settings = standIn && config ? `CLAUDE_CONFIG_DIR=${shellQuote(config)} ` : '';
  return `cd ${shellQuote(folder)} && ${settings}${standIn ? shellQuote(standIn) : 'claude'}`;
}
