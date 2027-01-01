import { homedir } from 'node:os';
import { LOG_IN } from './claude-login-rules';
import type { Store } from './db';
import { StripbayError } from './errors';
import { claudeInTerminal, terminalSettings, type TerminalHost } from './terminal';
import type { ClaudeLogin, TerminalApp } from './types';

// The login of Claude Code: the agents of the owner and all Stripbay asks a model run on it. Out, nothing of it works.

// Reads it from Claude Code. Throws a StripbayError that says why it could not.
export type ClaudeLoginReader = () => Promise<ClaudeLogin>;

// Opens the terminal chosen in Settings on the login of Claude Code, which goes on in the owner's browser. Returns the
// terminal it opened.
export async function openToLogIn(store: Store, host: TerminalHost | null): Promise<TerminalApp> {
  const terminal = terminalSettings(store.home, host).chosen;
  if (!host || !terminal) throw new StripbayError('invalid', `Stripbay opens no terminal here: run ${LOG_IN} in one`);
  await host.open(terminal, homedir(), claudeInTerminal('auth login'));
  return terminal;
}
