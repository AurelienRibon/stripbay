import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getApp } from './apps';
import { envFileValue, setEnvFileValue } from './config';
import { nowIso, type Store } from './db';
import { StripbayError } from './errors';
import type { AgentLauncher } from './launch';
import { recordLaunchedSession } from './launched';
import type { LiveMap } from './live';
import { attachCommand, runsInTerminal, shellQuote } from './resume-rules';
import { ticketSession } from './sessions';
import { getTicket } from './tickets';
import {
  TERMINAL_APP_NAMES,
  type Ticket,
  type TerminalApp,
  type TerminalPatch,
  type TerminalSettings,
  type TicketSession,
} from './types';

// Opens the session of an agent in a terminal, in one click: the owner talks to it there. The terminal is the one
// chosen in Settings, kept in <home>/.env with the other settings, read at each use.

// The terminals of this machine.
export interface TerminalHost {
  // Those Stripbay can open here, in the order of TERMINAL_APPS.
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
    throw new StripbayError('invalid', `${TERMINAL_APP_NAMES[patch.chosen]} is not installed on this machine`);
  }
  setEnvFileValue(envFile(home), CHOSEN, patch.chosen);
  return terminalSettings(home, host);
}

// The command that runs Claude Code in a terminal. The stand-in of a demo runs in its place, on the config of the demo.
export function claudeInTerminal(args = ''): string {
  const { STRIPBAY_CLAUDE: standIn, CLAUDE_CONFIG_DIR: config } = process.env;
  const settings = standIn && config ? `CLAUDE_CONFIG_DIR=${shellQuote(config)} ` : '';
  return `${settings}${standIn ? shellQuote(standIn) : 'claude'} ${args}`.trimEnd();
}

// Opens the session of the ticket in the chosen terminal, from its folder, attached to it in the background: closing
// the terminal leaves it running, and the owner's words still wake it up from the ticket. One that is not running is
// resumed in the background first, idle until the owner writes to it there. Returns the terminal it opened.
export async function openInTerminal(
  store: Store,
  host: TerminalHost | null,
  launcher: AgentLauncher,
  ref: string,
  sessionId: string,
  readLive: () => LiveMap,
): Promise<TerminalApp> {
  const ticket = getTicket(store, ref);
  const session = ticketSession(store, ticket.id, sessionId, readLive());
  const app = terminalSettings(store.home, host).chosen;
  if (!host || !app) throw new StripbayError('invalid', 'Stripbay opens no terminal on this machine');
  const name = session.live?.name ?? session.name ?? sessionId;
  if (runsInTerminal(session)) throw new StripbayError('conflict', `The session "${name}" runs in a terminal already`);
  if (!existsSync(session.cwd)) {
    throw new StripbayError('conflict', `The folder the session "${name}" worked in is gone: ${session.cwd}`);
  }
  const jobId = session.live?.jobId ?? (await resumeIdle(store, launcher, ticket, session));
  await host.open(app, session.cwd, attachCommand(session.cwd, jobId));
  return app;
}

// Resumes the session in the background without a prompt, and resolves to its job id. Stripbay put it there: it takes
// it out once its work is over, as any session it resumed.
async function resumeIdle(
  store: Store,
  launcher: AgentLauncher,
  ticket: Ticket,
  session: TicketSession,
): Promise<string> {
  const { agentInstructions } = getApp(store, ticket.app);
  const request = { sessionId: session.sessionId, cwd: session.cwd, prompt: null, instructions: agentInstructions };
  const jobId = await launcher.resume(request);
  recordLaunchedSession(store, session.sessionId, nowIso());
  return jobId;
}

function envFile(home: string): string {
  return join(home, '.env');
}
