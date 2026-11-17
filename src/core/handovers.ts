import type { Store } from './db';

// An agent calling the owner on a ticket: a question blocks it, a summary sends it to review, a request leaves it
// where it is.
export interface Handover {
  eventId: number;
  ticketId: string;
  kind: 'question' | 'summary' | 'request';
  title: string; // of the question, the summary or the request
  app: { name: string; color: string; private: boolean };
}

export function lastEventId(store: Store): number {
  return store.db.query<{ id: number | null }, []>('SELECT max(id) AS id FROM events').get()?.id ?? 0;
}

// Oldest first.
export function handoversAfter(store: Store, eventId: number): Handover[] {
  return store.db
    .query<HandoverRow, [number]>(
      `SELECT e.id, e.ticket_id, e.kind, e.title, a.name, a.color, a.private
       FROM events e JOIN tickets t ON t.id = e.ticket_id JOIN apps a ON a.key = t.app
       WHERE e.id > ? AND e.kind IN ('question', 'summary', 'request') AND e.author = 'agent'
       ORDER BY e.id`,
    )
    .all(eventId)
    .map((row) => ({
      eventId: row.id,
      ticketId: row.ticket_id,
      kind: row.kind,
      title: row.title,
      app: { name: row.name, color: row.color, private: row.private === 1 },
    }));
}

interface HandoverRow {
  id: number;
  ticket_id: string;
  kind: Handover['kind'];
  title: string;
  name: string;
  color: string;
  private: number;
}
