import { artifactsByEvent, artifactStorage, thumbnailPath } from './artifacts';
import { callerSessionId, type Caller } from './context';
import type { Store } from './db';
import { StripbayError } from './errors';
import { eventRef } from './event-refs';
import { parseExplanation } from './explain';
import type { ActivityItem, Aside, Author, DeniedCall, EventKind, TicketEvent } from './types';

export interface EventInput {
  kind: EventKind;
  title: string;
  body?: string;
  sessionId?: string; // the session it tells of, when not the caller's own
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
    .get(
      ticketId,
      input.kind,
      caller.author,
      input.title,
      input.body ?? '',
      input.sessionId ?? callerSessionId(caller),
      at,
    );
  if (!row) throw new Error('Event insert returned no id');
  return row.id;
}

// Deletes the events, their artifacts with them. Returns the files and folders those artifacts kept, to remove once
// the deletion is committed. Runs inside the caller's transaction.
export function deleteEvents(store: Store, eventIds: number[]): string[] {
  const artifacts = [...artifactsByEvent(store, eventIds).values()].flat();
  store.db.query('DELETE FROM events WHERE id IN (SELECT value FROM json_each(?))').run(JSON.stringify(eventIds));
  return artifacts.flatMap((artifact) => {
    const stored = artifactStorage(store.home, artifact);
    return stored ? [stored, thumbnailPath(stored)] : [];
  });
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

// Each event with the call auto mode refused, when it is the request Stripbay made of one, and with its answer,
// when it is a side question.
const EVENT_COLUMNS = `e.*, d.tool AS denied_tool, d.action AS denied_action, d.allowed AS denied_allowed,
  d.explanation AS denied_explanation, d.explaining AS denied_explaining,
  a.session_id AS aside_session, a.answer AS aside_answer, a.error AS aside_error, a.asking AS aside_asking,
  a.follows AS aside_follows`;
const EVENTS = 'events e LEFT JOIN denied_calls d ON d.event_id = e.id LEFT JOIN asides a ON a.event_id = e.id';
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
  aside_session: string | null;
  aside_answer: string | null;
  aside_error: string | null;
  aside_asking: number | null; // 0 or 1
  aside_follows: number | null;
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
    aside: asideOf(row),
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

function asideOf(row: EventRow): Aside | null {
  if (row.aside_session === null) return null;
  return {
    sessionId: row.aside_session,
    answer: row.aside_answer,
    error: row.aside_error,
    asking: row.aside_asking === 1,
    follows: row.aside_follows,
  };
}
