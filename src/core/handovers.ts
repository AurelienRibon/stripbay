import type { Store } from './db';

// An agent handing a ticket to the owner: a question blocks it, a summary sends it to review.
export interface Handover {
  eventId: number;
  ticketId: string;
  kind: 'question' | 'summary';
  title: string; // of the question or the summary
  private: boolean; // the ticket's app is private
}

export function lastEventId(store: Store): number {
  return store.db.query<{ id: number | null }, []>('SELECT max(id) AS id FROM events').get()?.id ?? 0;
}

// Oldest first.
export function handoversAfter(store: Store, eventId: number): Handover[] {
  return store.db
    .query<HandoverRow, [number]>(
      `SELECT e.id, e.ticket_id, e.kind, e.title, a.private
       FROM events e JOIN tickets t ON t.id = e.ticket_id JOIN apps a ON a.key = t.app
       WHERE e.id > ? AND e.kind IN ('question', 'summary') AND e.author = 'agent'
       ORDER BY e.id`,
    )
    .all(eventId)
    .map((row) => ({
      eventId: row.id,
      ticketId: row.ticket_id,
      kind: row.kind,
      title: row.title,
      private: row.private === 1,
    }));
}

interface HandoverRow {
  id: number;
  ticket_id: string;
  kind: Handover['kind'];
  title: string;
  private: number;
}
