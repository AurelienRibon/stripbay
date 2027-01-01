import { isMidTurn, resumeBlocker, runsInTerminal, type ResumedTicket } from '../../../src/core/resume-rules';
import type { TerminalSettings, TicketSession } from '../../../src/core/types';

// Why an action of an agent's card is unavailable, as its tooltip says it, or null when it is available. The
// card shows every action, greyed out with its reason when it cannot run.
export interface SessionBlockers {
  terminal: string | null;
  resume: string | null;
  retry: string | null;
  stop: string | null;
  delete: string | null;
}

export function sessionBlockers(
  ticket: ResumedTicket,
  session: TicketSession,
  terminal: TerminalSettings | undefined,
  claude: string | null = null, // why Claude Code can work on nothing now
): SessionBlockers {
  const resume = resumeBlocker(ticket, session);
  return {
    terminal: terminalBlocker(session, terminal),
    resume: claude ?? (resume && `It ${resume}.`),
    retry: claude ?? retryBlocker(session),
    stop: stopBlocker(session),
    delete: deleteBlocker(session),
  };
}

// A session in a terminal is in front of its owner already: a second terminal would run a copy of it.
export function terminalBlocker(session: TicketSession, terminal: TerminalSettings | undefined): string | null {
  if (runsInTerminal(session)) return 'It runs in a terminal already: go on there.';
  if (terminal?.chosen === null) return 'Stripbay can open no terminal on this machine.';
  return null;
}

// Told to retry by a comment: only a session whose claim runs on the ticket hears it.
function retryBlocker(session: TicketSession): string | null {
  if (!session.listening) return 'It is not listening: resume it instead.';
  if (session.live && isMidTurn(session.live)) return 'It is in the middle of a turn.';
  return null;
}

function stopBlocker(session: TicketSession): string | null {
  if (!session.live) return 'It is not running anymore.';
  if (!session.live.jobId) return 'It runs in a terminal, not in the background: stop it there.';
  return null;
}

function deleteBlocker(session: TicketSession): string | null {
  if (!session.live) return null;
  return session.live.jobId
    ? 'It is still running: stop it first.'
    : 'It is still running in a terminal: end it there first.';
}
