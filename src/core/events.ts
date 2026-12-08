import { artifactsByEvent } from './artifacts';
import { callerSessionId, type Caller } from './context';
import type { Store } from './db';
import { StripbayError } from './errors';
import { eventRef } from './event-refs';
import { parseExplanation } from './explain';
import type { ActivityItem, Author, DeniedCall, EventKind, TicketEvent } from './types';

export interface EventInput {
  kind: EventKind;
  title: string;
  body?: string;
}

export interface ActivityFilter {
  limit: number;
  app?: string; // App.key
}

// Inserts an event and marks the ticket as updated. Runs inside the caller's transaction.
export function insertEvent(store: Store, ticketId: string, input: EventInput, caller: Caller, at: string): number {
  store.db.query('UPDATE tickets SET updated_at = ? WHERE id = ?').run(at, ticketId);
  const row = store.db
    .query<{ id: number }, [string, string, string, string, string, string | null, string]>(
      `INSERT INTO events (ticket_id, kind, author, title, body, session_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .get(ticketId, input.kind, caller.author, input.title, input.body ?? '', callerSessionId(caller), at);
  if (!row) throw new Error('Event insert returned no id');
  return row.id;
}

// Events of a ticket with an id greater than `afterId`, oldest first.
export function listEvents(store: Store, ticketId: string, afterId = 0): TicketEvent[] {
  const rows = store.db
    .query<EventRow, [string, number]>(`${SELECT_EVENTS} WHERE e.ticket_id = ? AND e.id > ? ORDER BY e.id`)
    .all(ticketId, afterId);
  return withArtifacts(store, rows, toEvent);
}

// When the last event of the given tickets was written, null when they have none.
export function lastEventAt(store: Store, ticketIds: string[]): string | null {
  return (
    store.db
      .query<{ at: string | null }, [string]>(
        'SELECT max(created_at) AS at FROM events WHERE ticket_id IN (SELECT value FROM json_each(?))',
      )
      .get(JSON.stringify(ticketIds))?.at ?? null
  );
}

export function getEvent(store: Store, eventId: number): TicketEvent {
  const rows = store.db.query<EventRow, [number]>(`${SELECT_EVENTS} WHERE e.id = ?`).all(eventId);
  const [event] = withArtifacts(store, rows, toEvent);
  if (!event) throw new StripbayError('not_found', `Event ${eventRef(eventId)} not found`);
  return event;
}

// Latest events across tickets, newest first.
export function listActivity(store: Store, filter: ActivityFilter): ActivityItem[] {
  const rows = store.db
    .query<ActivityRow, [string | null, string | null, number]>(
      `SELECT ${EVENT_COLUMNS}, t.title AS ticket_title, t.app AS app
       FROM ${EVENTS} JOIN tickets t ON t.id = e.ticket_id
       WHERE (? IS NULL OR t.app = ?) ORDER BY e.id DESC LIMIT ?`,
    )
    .all(filter.app ?? null, filter.app ?? null, filter.limit);
  return withArtifacts(store, rows, toActivityItem);
}

// What the owner last did on tickets, newest first: an approval or another change of status, an agent launched or
// resumed. One per ticket, the latest: sending a ticket back moves it to doing and resumes its agent, one gesture.
export function listOwnerMoves(store: Store, limit: number): ActivityItem[] {
  const rows = store.db
    .query<ActivityRow, [number]>(
      `SELECT ${EVENT_COLUMNS}, t.title AS ticket_title, t.app AS app
       FROM ${EVENTS} JOIN tickets t ON t.id = e.ticket_id
       WHERE e.id IN (
         SELECT max(id) FROM events
         WHERE kind = 'system' AND author = 'user'
           AND (title LIKE 'Status: %' OR title LIKE 'Agent launched: %' OR title LIKE 'Agent resumed: %')
         GROUP BY ticket_id)
       ORDER BY e.id DESC LIMIT ?`,
    )
    .all(limit);
  return withArtifacts(store, rows, toActivityItem);
}

// Each event with the call auto mode refused, when it is the request Stripbay made of one.
const EVENT_COLUMNS = `e.*, d.tool AS denied_tool, d.action AS denied_action, d.allowed AS denied_allowed,
  d.explanation AS denied_explanation, d.explaining AS denied_explaining`;
const EVENTS = 'events e LEFT JOIN denied_calls d ON d.event_id = e.id';
const SELECT_EVENTS = `SELECT ${EVENT_COLUMNS} FROM ${EVENTS}`;

interface EventRow {
  id: number;
  ticket_id: string;
  kind: EventKind;
  author: Author;
  title: string;
  body: string;
  session_id: string | null;
  created_at: string;
  handled_at: string | null;
  handled_by: Author | null;
  denied_tool: string | null;
  denied_action: string | null;
  denied_allowed: number | null; // 0 or 1, null without a verdict
  denied_explanation: string | null; // JSON
  denied_explaining: number | null; // 0 or 1
}

interface ActivityRow extends EventRow {
  ticket_title: string;
  app: string;
}

function withArtifacts<R extends EventRow, T>(
  store: Store,
  rows: R[],
  build: (row: R, artifacts: TicketEvent['artifacts']) => T,
): T[] {
  const eventIds = rows.map((row) => row.id);
  const artifacts = artifactsByEvent(store, eventIds);
  return rows.map((row) => build(row, artifacts.get(row.id) ?? []));
}

function toActivityItem(row: ActivityRow, artifacts: TicketEvent['artifacts']): ActivityItem {
  return { ...toEvent(row, artifacts), ticketTitle: row.ticket_title, app: row.app };
}

function toEvent(row: EventRow, artifacts: TicketEvent['artifacts']): TicketEvent {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    kind: row.kind,
    author: row.author,
    title: row.title,
    body: row.body,
    sessionId: row.session_id,
    artifacts,
    createdAt: row.created_at,
    handled: row.handled_at && row.handled_by ? { at: row.handled_at, by: row.handled_by } : null,
    denied: deniedCall(row),
  };
}

function deniedCall(row: EventRow): DeniedCall | null {
  if (row.denied_tool === null || row.denied_action === null) return null;
  const allowed = row.denied_allowed === null ? null : row.denied_allowed === 1;
  return {
    tool: row.denied_tool,
    action: row.denied_action,
    allowed,
    explanation: parseExplanation(row.denied_explanation),
    explaining: row.denied_explaining === 1,
  };
}
