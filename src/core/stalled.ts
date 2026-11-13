import type { Store } from './db';
import type { LiveMap } from './live';
import type { ApiError } from './types';

// A running session stopped on an API error, with the ticket it is on.
export interface StalledSession {
  sessionId: string;
  apiError: ApiError;
  ticket: StalledTicket | null; // null for a session no ticket knows
}

export interface StalledTicket {
  id: string;
  app: { name: string; color: string; private: boolean };
}

export function stalledSessions(store: Store, live: LiveMap): StalledSession[] {
  const stalled = [...live.values()].flatMap(({ sessionId, apiError }) => (apiError ? [{ sessionId, apiError }] : []));
  const tickets = ticketsOf(
    store,
    stalled.map((session) => session.sessionId),
  );
  return stalled.map((session) => ({ ...session, ticket: tickets.get(session.sessionId) ?? null }));
}

// The ticket each session is on: an open one before a closed one, then the one it wrote on last.
function ticketsOf(store: Store, sessionIds: string[]): Map<string, StalledTicket> {
  const rows = store.db
    .query<TicketRow, [string]>(
      `SELECT s.session_id, t.id, a.name, a.color, a.private
       FROM sessions s JOIN tickets t ON t.id = s.ticket_id JOIN apps a ON a.key = t.app
       WHERE s.session_id IN (SELECT value FROM json_each(?))
       ORDER BY t.status IN ('done', 'dropped') DESC, s.last_seen_at, s.rowid`,
    )
    .all(JSON.stringify(sessionIds));
  // Rows come least wanted first: the last one of a session wins.
  return new Map(
    rows.map((row) => [
      row.session_id,
      { id: row.id, app: { name: row.name, color: row.color, private: row.private === 1 } },
    ]),
  );
}

interface TicketRow {
  session_id: string;
  id: string;
  name: string;
  color: string;
  private: number;
}
