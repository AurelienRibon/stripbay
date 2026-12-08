import type { Store } from './db';
import type { Ticket } from './types';

// The tickets the owner deleted. Deleting a ticket leaves nothing of it, its timeline included: what it was
// called is kept here, for the page of its app to remind him of it (owner-moves.ts).

export interface DeletedTicket {
  ticketId: string; // the id it had: no ticket gets it again
  title: string;
  deletedAt: string;
}

// Runs inside the caller's transaction, before the ticket goes.
export function rememberDeleted(store: Store, ticket: Ticket, at: string): void {
  store.db
    .query('INSERT INTO deleted_tickets (ticket_id, app, title, deleted_at) VALUES (?, ?, ?, ?)')
    .run(ticket.id, ticket.app, ticket.title, at);
}

// Those of an app, the last deleted first.
export function deletedTickets(store: Store, app: string, limit: number): DeletedTicket[] {
  return store.db
    .query<DeletedTicket, [string, number]>(
      `SELECT ticket_id AS ticketId, title, deleted_at AS deletedAt FROM deleted_tickets
       WHERE app = ? ORDER BY id DESC LIMIT ?`,
    )
    .all(app, limit);
}
