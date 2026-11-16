import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { envFileValue, setEnvFileValue } from './config';
import type { Store } from './db';
import { DocketError } from './errors';
import type { LiveMap } from './live';
import { resumeCommand, runsInTerminal } from './resume-rules';
import { ticketSession } from './sessions';
import { getTicket } from './tickets';
import { TERMINAL_APP_NAMES, type TerminalApp, type TerminalPatch, type TerminalSettings } from './types';

// Opens the session of an agent in a terminal, in one click: the owner talks to it there. The terminal is the one
// chosen in Settings, kept in <home>/.env with the other settings, read at each use.

// The terminals of this machine.
export interface TerminalHost {
  // Those Docket can open here, in the order of TERMINAL_APPS.
  installed(): TerminalApp[];
  // Opens the terminal in the folder and runs the command there: in a new tab where the terminal can, else in a new
  // window. Resolves once the terminal has it.
  open(app: TerminalApp, cwd: string, command: string): Promise<void>;
}

const CHOSEN = 'TERMINAL_APP';

export function terminalSettings(home: string, host: TerminalHost | null): TerminalSettings {
  const installed = host?.installed() ?? [];
  const written = envFileValue(envFile(home), CHOSEN);
  return { chosen: installed.find((app) => app === written) ?? installed[0] ?? null, installed };
}

export function updateTerminalSettings(
  home: string,
  host: TerminalHost | null,
  patch: TerminalPatch,
): TerminalSettings {
  if (!host?.installed().includes(patch.chosen)) {
    throw new DocketError('invalid', `${TERMINAL_APP_NAMES[patch.chosen]} is not installed on this machine`);
  }
  setEnvFileValue(envFile(home), CHOSEN, patch.chosen);
  return terminalSettings(home, host);
}

// Resumes the session of the ticket in the chosen terminal, from its folder, with the command the owner would
// copy. Returns the terminal it opened.
export async function openInTerminal(
  store: Store,
  host: TerminalHost | null,
  ref: string,
  sessionId: string,
  live: LiveMap,
): Promise<TerminalApp> {
  const session = ticketSession(store, getTicket(store, ref).id, sessionId, live);
  const app = terminalSettings(store.home, host).chosen;
  if (!host || !app) throw new DocketError('invalid', 'Docket opens no terminal on this machine');
  const name = session.live?.name ?? session.name ?? sessionId;
  if (runsInTerminal(session)) throw new DocketError('conflict', `The session "${name}" runs in a terminal already`);
  if (!existsSync(session.cwd)) {
    throw new DocketError('conflict', `The folder the session "${name}" worked in is gone: ${session.cwd}`);
  }
  await host.open(app, session.cwd, resumeCommand(session));
  return app;
}

function envFile(home: string): string {
  return join(home, '.env');
}
