import type { TicketDetail } from './types';

// Rules about resetting a ticket that need no database: shared by the server and the web UI.

// The line the timeline keeps of a reset.
export const RESET = 'Ticket reset';

type Resettable = Pick<TicketDetail, 'events' | 'sessions' | 'prs' | 'localMerge'>;

// Why the ticket cannot be reset, null when it can. A reset starts over work that went nowhere: what reached
// GitHub or the default branch, and an agent in a terminal the owner sits in front of, are his to wind up first.
// Agents in the background are stopped with the reset.
export function whyNotResettable(ticket: Resettable): string | null {
  if (ticket.sessions.some((session) => session.live && !session.live.jobId)) {
    return 'An agent works on it in a terminal: stop it there first.';
  }
  const merged = ticket.prs.some((pr) => pr.state === 'merged') || ticket.localMerge?.mergedAt;
  if (merged) return 'Its work is merged: there is nothing to start over.';
  if (ticket.prs.some((pr) => pr.state !== 'closed')) return 'Its pull request is open: close it first.';
  if (isUntouched(ticket)) return 'Nothing happened on it yet.';
  return null;
}

// Nothing but its creation, and the reset that brought it back there.
function isUntouched(ticket: Resettable): boolean {
  const later = ticket.events.slice(1);
  const reset = later.every((event) => event.kind === 'system' && event.title === RESET);
  return reset && ticket.sessions.length === 0 && ticket.prs.length === 0 && ticket.localMerge === null;
}
