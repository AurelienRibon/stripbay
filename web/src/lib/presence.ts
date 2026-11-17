import type { TicketSession, TicketStatus } from '../../../src/core/types';

// Whether an agent hears the owner on a ticket.
// listening: a session hears him there (hearsOwner, listeners.ts), his words reach the agent as they come.
// needs-you: a session is stopped on him, a question or a permission prompt.
// stalled: a session stopped on an API error, and does nothing until it is told to go on, listening or not.
// deaf: an agent is or was on it, and nothing he writes reaches one.
export type Presence = 'listening' | 'needs-you' | 'stalled' | 'deaf';

// What Claude Code reports for a session stopped on the owner.
const STOPPED_ON_OWNER = 'waiting';
// Where a ticket is in an agent's hands, or back from them: with nobody listening, something is missing.
export const AGENT_WORK: ReadonlySet<TicketStatus> = new Set(['doing', 'review', 'blocked']);

// Null for a session that ended: it is not there to hear anything.
export function sessionPresence(session: TicketSession): Presence | null {
  if (session.live?.apiError) return 'stalled';
  if (session.live?.status === STOPPED_ON_OWNER) return 'needs-you';
  if (session.listening) return 'listening';
  return session.live ? 'deaf' : null;
}

// Null when no agent has to do with the ticket now: none ever came, or it is not agent work and none listens.
export function ticketPresence(status: TicketStatus, sessions: TicketSession[]): Presence | null {
  const involved = AGENT_WORK.has(status) ? sessions : sessions.filter((session) => session.listening);
  if (!involved.length) return null;
  if (involved.some((session) => session.live?.apiError)) return 'stalled';
  if (involved.some((session) => session.live?.status === STOPPED_ON_OWNER)) return 'needs-you';
  return involved.some((session) => session.listening) ? 'listening' : 'deaf';
}
