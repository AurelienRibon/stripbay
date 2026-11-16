import type { PullRequest, TicketSession, TicketStatus } from './types';

// Rules about resuming a session that need no database: shared by the server and the web UI.

const CLOSED: ReadonlySet<TicketStatus> = new Set(['done', 'dropped']);
// What Claude Code reports for a session in the middle of a turn: working, or stopped on the owner.
const MID_TURN: ReadonlySet<string> = new Set(['busy', 'waiting']);

// What a resume needs to know of the ticket.
export interface ResumedTicket {
  status: TicketStatus;
  prs: Pick<PullRequest, 'mergeBlocker'>[];
}

// Why Docket does not resume the session on the ticket, to read after its name. Null when it does: a session
// that ended, or one in the background that sits there and hears nothing or stopped on an API error. A closed
// ticket has work left only when Docket could not merge one of its pull requests.
export function resumeBlocker(
  ticket: ResumedTicket,
  session: Pick<TicketSession, 'listening' | 'live'>,
): string | null {
  if (CLOSED.has(ticket.status) && !mergeBlocked(ticket)) return 'has nothing left to do on a closed ticket';
  const { live } = session;
  if (!live) return null;
  if (!live.jobId) return 'runs in a terminal, not in the background: tell it there';
  if (MID_TURN.has(live.status)) return 'is in the middle of a turn';
  if (session.listening && !live.apiError) return 'is listening already';
  return null;
}

// The command that resumes the session by hand, from its folder. It joins one still running in the background.
export function resumeCommand(session: Pick<TicketSession, 'cwd' | 'sessionId'>): string {
  return `cd ${shellQuote(session.cwd)} && claude --resume ${shellQuote(session.sessionId)}`;
}

// A session running in a terminal is in front of its owner already: a second terminal would run a copy of it.
export function runsInTerminal(session: Pick<TicketSession, 'live'>): boolean {
  return Boolean(session.live && !session.live.jobId);
}

// The ticket is approved and Docket could not merge one of its pull requests: an agent has to fix it.
export function mergeBlocked(ticket: ResumedTicket): boolean {
  return ticket.status === 'done' && ticket.prs.some((pr) => pr.mergeBlocker !== null);
}

function shellQuote(value: string): string {
  return /^[\w@%+=:,./~-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}
