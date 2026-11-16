import type { TicketDetail } from './types';

// Rules about moving a ticket to another app that need no database: shared by the server and the web UI.

// A ticket nobody worked on yet, no agent session and no pull request: one created in the wrong app, noticed at
// once. Its id goes with the move, and nothing points to it yet.
export function isMovable(ticket: Pick<TicketDetail, 'sessions' | 'prs'>): boolean {
  return ticket.sessions.length === 0 && ticket.prs.length === 0;
}
