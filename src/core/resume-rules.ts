import type { TicketSession, TicketStatus } from './types';

// Rules about resuming a session that need no database: shared by the server and the web UI.

const CLOSED: ReadonlySet<TicketStatus> = new Set(['done', 'dropped']);
// What Claude Code reports for a session in the middle of a turn: working, or stopped on the owner.
const MID_TURN: ReadonlySet<string> = new Set(['busy', 'waiting']);

// Why Docket does not resume the session on a ticket in this status, to read after its name. Null when it
// does: a session that ended, or one in the background that sits there and hears nothing or stopped on an
// API error.
export function resumeBlocker(status: TicketStatus, session: Pick<TicketSession, 'listening' | 'live'>): string | null {
  if (CLOSED.has(status)) return 'has nothing left to do on a closed ticket';
  const { live } = session;
  if (!live) return null;
  if (!live.jobId) return 'runs in a terminal, not in the background: tell it there';
  if (MID_TURN.has(live.status)) return 'is in the middle of a turn';
  if (session.listening && !live.apiError) return 'is listening already';
  return null;
}
