import { existsSync } from 'node:fs';
import type { Caller } from './context';
import { writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { hearsOwner } from './listeners';
import type { LiveMap, RunningSession } from './live';
import type { LiveSession, LiveState, TicketSession } from './types';
import { parseStringList } from './validate';

const MAIN_BRANCHES = new Set(['main', 'master']);

// Remembers that an agent session worked on the ticket and, for the session that claimed it, the
// feature branch it works on. Runs inside the caller's transaction. No-op for the user.
export function recordAgent(store: Store, ticketId: string, caller: Caller, at: string): void {
  if (caller.author !== 'agent') return;
  store.db
    .query(
      `INSERT INTO sessions (ticket_id, session_id, cwd, branch, name, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (ticket_id, session_id) DO UPDATE SET cwd = excluded.cwd, branch = excluded.branch,
         name = coalesce(excluded.name, sessions.name), last_seen_at = excluded.last_seen_at`,
    )
    .run(ticketId, caller.sessionId, caller.cwd, caller.branch, caller.name, at, at);
  if (caller.branch && !MAIN_BRANCHES.has(caller.branch)) {
    store.db
      .query('UPDATE tickets SET branch = ? WHERE id = ? AND claimed_session = ?')
      .run(caller.branch, ticketId, caller.sessionId);
  }
}

// Whether the session already wrote on the ticket.
export function hasWorkedOn(store: Store, ticketId: string, sessionId: string): boolean {
  const row = store.db
    .query<{ found: number }, [string, string]>(
      'SELECT 1 AS found FROM sessions WHERE ticket_id = ? AND session_id = ?',
    )
    .get(ticketId, sessionId);
  return row !== null;
}

// The last event of the ticket `stripbay claim` reported to the session, 0 when it reported none.
export function seenEventId(store: Store, ticketId: string, sessionId: string): number {
  return (
    store.db
      .query<{ seen_event: number }, [string, string]>(
        'SELECT seen_event FROM sessions WHERE ticket_id = ? AND session_id = ?',
      )
      .get(ticketId, sessionId)?.seen_event ?? 0
  );
}

// The session was told everything up to the event: a claim started again repeats none of it.
export function markSeen(store: Store, ticketIds: string[], sessionId: string, eventId: number): void {
  writeTx(store, () =>
    store.db
      .query(
        'UPDATE sessions SET seen_event = ? WHERE session_id = ? AND ticket_id IN (SELECT value FROM json_each(?))',
      )
      .run(eventId, sessionId, JSON.stringify(ticketIds)),
  );
}

export function workedOn(store: Store, ticketId: string, sessionId: string): boolean {
  return (
    store.db
      .query<{ found: number }, [string, string]>(
        'SELECT 1 AS found FROM sessions WHERE ticket_id = ? AND session_id = ?',
      )
      .get(ticketId, sessionId) !== null
  );
}

// Sessions of each given ticket, most recently seen first.
export function sessionsByTicket(store: Store, ticketIds: string[], live: LiveMap): Map<string, TicketSession[]> {
  const rows = store.db
    .query<SessionRow, [string]>(
      `SELECT sessions.*, apps.paths AS app_paths, tickets.claimed_session IS sessions.session_id AS claimed,
         EXISTS (SELECT 1 FROM tickets other
           WHERE other.claimed_session = sessions.session_id AND other.id != sessions.ticket_id) AS claimed_elsewhere
       FROM sessions JOIN tickets ON tickets.id = sessions.ticket_id JOIN apps ON apps.key = tickets.app
       WHERE ticket_id IN (SELECT value FROM json_each(?))
       ORDER BY last_seen_at DESC, sessions.rowid DESC`,
    )
    .all(JSON.stringify(ticketIds));
  const byTicket = new Map<string, TicketSession[]>();
  for (const row of rows) byTicket.set(row.ticket_id, [...(byTicket.get(row.ticket_id) ?? []), toSession(row, live)]);
  return byTicket;
}

export function ticketSessions(store: Store, ticketId: string, live: LiveMap): TicketSession[] {
  return sessionsByTicket(store, [ticketId], live).get(ticketId) ?? [];
}

// The session as the ticket knows it: only one that worked on it.
export function ticketSession(store: Store, ticketId: string, sessionId: string, live: LiveMap): TicketSession {
  const session = ticketSessions(store, ticketId, live).find((each) => each.sessionId === sessionId);
  if (!session) throw new StripbayError('not_found', `No session ${sessionId} worked on ${ticketId}`);
  return session;
}

// The session that worked on the ticket last, null when none did.
export function lastSessionId(store: Store, ticketId: string): string | null {
  return (
    store.db
      .query<{ session_id: string }, [string]>(
        'SELECT session_id FROM sessions WHERE ticket_id = ? ORDER BY last_seen_at DESC, rowid DESC LIMIT 1',
      )
      .get(ticketId)?.session_id ?? null
  );
}

// The ticket the session works on: the one in doing for it, else the last it worked on. Null for a session that
// worked on none.
export function currentTicket(store: Store, sessionId: string): string | null {
  return (
    store.db
      .query<{ ticket_id: string }, [string]>(
        `SELECT s.ticket_id FROM sessions s JOIN tickets t ON t.id = s.ticket_id WHERE s.session_id = ?
         ORDER BY t.claimed_session IS s.session_id DESC, s.last_seen_at DESC, s.rowid DESC LIMIT 1`,
      )
      .get(sessionId)?.ticket_id ?? null
  );
}

// Every running Claude Code session, with the tickets it worked on.
export function listLiveSessions(store: Store, live: LiveMap): LiveSession[] {
  const rows = store.db
    .query<{ session_id: string; ticket_id: string }, [string]>(
      `SELECT session_id, ticket_id FROM sessions WHERE session_id IN (SELECT value FROM json_each(?))
       ORDER BY last_seen_at DESC`,
    )
    .all(JSON.stringify([...live.keys()]));
  return [...live.values()]
    .map((session) => ({
      ...session,
      ticketIds: rows.filter((row) => row.session_id === session.sessionId).map((row) => row.ticket_id),
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

interface SessionRow {
  ticket_id: string;
  session_id: string;
  cwd: string;
  app_paths: string; // JSON, the folders of the app of the ticket
  branch: string | null;
  name: string | null;
  first_seen_at: string;
  last_seen_at: string;
  seen_event: number;
  claimed: number; // 0 or 1
  claimed_elsewhere: number; // 0 or 1
  listener_pid: number | null;
  listening_since: string | null;
}

function toSession(row: SessionRow, live: LiveMap): TicketSession {
  const running = live.get(row.session_id);
  return {
    ticketId: row.ticket_id,
    sessionId: row.session_id,
    cwd: resumeFolder(row),
    branch: row.branch,
    name: row.name,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    seenEventId: row.seen_event,
    listening: hearsOwner(row, running),
    claimed: row.claimed === 1,
    claimedElsewhere: row.claimed_elsewhere === 1,
    live: running ? liveState(running) : null,
  };
}

// Where the session resumes from: the folder it last ran stripbay from, else the one agents of the app start from. The
// first may not exist: a folder its branch adds is in the main checkout after the merge only (context.ts), and a
// scratch folder goes with its session.
function resumeFolder({ cwd, app_paths }: SessionRow): string {
  if (existsSync(cwd)) return cwd;
  return parseStringList(app_paths).find((path) => existsSync(path)) ?? cwd;
}

function liveState(running: RunningSession): LiveState {
  const { pid, status, name, jobId, setup, context, apiError } = running;
  return { pid, status, name, jobId, setup, context, apiError };
}
