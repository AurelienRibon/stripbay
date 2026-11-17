import type { Store } from './db';

// An agent calling the owner on a ticket: a question blocks it, a summary sends it to review, a request leaves it
// where it is. So does its comment on a ticket he approved: its answer to what he wrote there since, and no
// status changes to tell him.
export interface Handover {
  eventId: number;
  ticketId: string;
  kind: 'question' | 'summary' | 'request' | 'answer';
  title: string; // of the question, the summary, the request or the comment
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
       WHERE e.id > ? AND e.author = 'agent'
         AND (e.kind IN ('question', 'summary', 'request') OR ${ANSWER_SQL})
       ORDER BY e.id`,
    )
    .all(eventId)
    .map((row) => ({
      eventId: row.id,
      ticketId: row.ticket_id,
      kind: row.kind === 'comment' ? 'answer' : row.kind,
      title: row.title,
      app: { name: row.name, color: row.color, private: row.private === 1 },
    }));
}

// A comment written since the approval: one from before is no answer, whenever it is read.
const ANSWER_SQL = "(e.kind = 'comment' AND t.status = 'done' AND e.created_at > t.closed_at)";

interface HandoverRow {
  id: number;
  ticket_id: string;
  kind: Exclude<Handover['kind'], 'answer'> | 'comment';
  title: string;
  name: string;
  color: string;
  private: number;
}
