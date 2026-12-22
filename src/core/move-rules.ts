import type { TicketDetail } from './types';

// Rules about moving a ticket to another app that need no database: shared by the server and the web UI.

// A ticket nobody worked on yet, no agent session, branch or pull request: one created in the wrong app, noticed at
// once. Its id goes with the move, and nothing points to it yet. The branch an agent deleted since left behind is
// named after that id: the next agent finds it by it.
export function isMovable(ticket: Pick<TicketDetail, 'sessions' | 'prs' | 'branch'>): boolean {
  return ticket.sessions.length === 0 && ticket.prs.length === 0 && ticket.branch === null;
}
