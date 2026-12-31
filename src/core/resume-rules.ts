import type { LiveState, TicketSession, TicketStatus } from './types';

// Rules about resuming a session that need no database: shared by the server and the web UI.

// What Claude Code reports for a session in the middle of a turn: working, or stopped on the owner.
const MID_TURN: ReadonlySet<string> = new Set(['busy', 'waiting']);

// What a resume needs to know of the ticket.
export interface ResumedTicket {
  status: TicketStatus;
}

// Why Stripbay does not resume the session on the ticket, to read after its name. Null when it does: a session
// that ended, or one in the background that sits there and hears nothing or stopped on an API error. An
// approved ticket may have more for it (a merge to unblock, a word of the owner), a dropped one has not.
export function resumeBlocker(
  ticket: ResumedTicket,
  session: Pick<TicketSession, 'listening' | 'live'>,
): string | null {
  if (ticket.status === 'dropped') return 'has nothing left to do on a dropped ticket';
  const { live } = session;
  if (!live) return null;
  if (!live.jobId) return 'runs in a terminal, not in the background: tell it there';
  if (isMidTurn(live)) return 'is in the middle of a turn';
  if (session.listening && !live.apiError) return 'is listening already';
  return null;
}

// The command that resumes the session by hand, from its folder. It joins one still running in the background.
export function resumeCommand(session: Pick<TicketSession, 'cwd' | 'sessionId'>): string {
  return `cd ${shellQuote(session.cwd)} && claude --resume ${shellQuote(session.sessionId)}`;
}

// The command that opens a session running in the background in a terminal, from its folder. It stays a background
// session: closing the terminal leaves it running.
export function attachCommand(cwd: string, jobId: string): string {
  return `cd ${shellQuote(cwd)} && claude attach ${shellQuote(jobId)}`;
}

export function isMidTurn(live: Pick<LiveState, 'status'>): boolean {
  return MID_TURN.has(live.status);
}

// A session running in a terminal is in front of its owner already: a second terminal would run a copy of it.
export function runsInTerminal(session: Pick<TicketSession, 'live'>): boolean {
  return Boolean(session.live && !session.live.jobId);
}

export function shellQuote(value: string): string {
  return /^[\w@%+=:,./~-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}
