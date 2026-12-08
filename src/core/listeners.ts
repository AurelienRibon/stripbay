import { nowIso, writeTx, type Store } from './db';
import { BUSY, isAlive, type RunningSession } from './live';

// A `stripbay claim` process stays open and tells its session what the owner does on its tickets: the session
// listens on them. The process signs each ticket with its pid, so listening lasts exactly as long as it runs,
// however it ends.

// A session that stopped listening a moment ago goes on with the same stretch: its claim ends after 29 minutes,
// before its monitor does, and the agent starts it again.
const RESTART_WITHIN_MS = 10 * 60_000;

// Tickets a listening process still has, and those another session took from it.
export interface Listened {
  kept: string[];
  takenOver: string[];
}

// What the row of a session on a ticket says of its listening there.
export interface ListenerState {
  listener_pid: number | null;
  listening_since: string | null;
  last_seen_at: string;
}

export function isListening(listenerPid: number | null): boolean {
  return listenerPid !== null && isAlive(listenerPid);
}

// Whether the owner's words reach the session on the ticket: its claim runs there, or its monitor ended it a
// moment ago in the middle of a turn. The agent starts it again at its next step and hears there what it
// missed, no later than a running claim would have told it: a turn takes events between its steps only.
export function hearsOwner(state: ListenerState, running: RunningSession | undefined, now = new Date()): boolean {
  return isListening(state.listener_pid) || (running?.status === BUSY && continues(state, now));
}

// When the stretch of listening the session is in on these tickets started: now, unless it was interrupted a
// moment ago on all of them. To read before the session writes anything.
export function listeningSince(store: Store, ticketIds: string[], sessionId: string, now = new Date()): string {
  const starts = stretchStarts(store, ticketIds, sessionId, now);
  return starts.length === ticketIds.length ? starts.reduce((a, b) => (a < b ? a : b)) : now.toISOString();
}

// Whether the session goes on with a stretch of listening on all these tickets, rather than starting one: it
// missed nothing in between. To read before the session writes anything.
export function listensOn(store: Store, ticketIds: string[], sessionId: string, now = new Date()): boolean {
  return stretchStarts(store, ticketIds, sessionId, now).length === ticketIds.length;
}

// Runs once the session has a row on each ticket: any write of it on the ticket made one.
export function startListening(store: Store, ticketIds: string[], sessionId: string, pid: number, since: string): void {
  writeTx(store, () =>
    store.db
      .query(
        `UPDATE sessions SET listener_pid = ?, listening_since = ?
         WHERE session_id = ? AND ticket_id IN (SELECT value FROM json_each(?))`,
      )
      .run(pid, since, sessionId, JSON.stringify(ticketIds)),
  );
}

// A newer claim of the session takes its tickets silently, another session taking one over ends it there.
export function listened(store: Store, ticketIds: string[], sessionId: string, pid: number): Listened {
  const rows = new Map(listenerRows(store, ticketIds, sessionId).map((row) => [row.ticket_id, row.listener_pid]));
  return {
    kept: ticketIds.filter((id) => rows.get(id) === pid),
    takenOver: ticketIds.filter((id) => (rows.get(id) ?? null) === null),
  };
}

// `over`: nothing is left to listen for, the stretch ends. Otherwise the process was interrupted, and the
// session may go on with another one.
export function stopListening(store: Store, sessionId: string, pid: number, over: boolean): void {
  const stretch = over ? 'listening_since = NULL' : 'last_seen_at = ?';
  writeTx(store, () =>
    store.db
      .query(`UPDATE sessions SET listener_pid = NULL, ${stretch} WHERE session_id = ? AND listener_pid = ?`)
      .run(...(over ? [] : [nowIso()]), sessionId, pid),
  );
}

// Another session takes the ticket: those listening on it are told and stop. Runs inside the caller's
// transaction.
export function endListening(store: Store, ticketId: string, exceptSession: string | null): void {
  store.db
    .query(
      `UPDATE sessions SET listener_pid = NULL, listening_since = NULL
       WHERE ticket_id = ? AND session_id IS NOT ? AND listener_pid IS NOT NULL`,
    )
    .run(ticketId, exceptSession);
}

// The session listening on the ticket, the latest seen when several do. Null when none does.
export function listeningSession(store: Store, ticketId: string): string | null {
  const rows = store.db
    .query<{ session_id: string; listener_pid: number }, [string]>(
      `SELECT session_id, listener_pid FROM sessions WHERE ticket_id = ? AND listener_pid IS NOT NULL
       ORDER BY last_seen_at DESC, rowid DESC`,
    )
    .all(ticketId);
  return rows.find((row) => isAlive(row.listener_pid))?.session_id ?? null;
}

// Who listens on what right now, as one string: it changes when a listening process starts or dies, whether
// it could say so or not.
export function listenersSignature(store: Store): string {
  return store.db
    .query<{ ticket_id: string; session_id: string; listener_pid: number }, []>(
      'SELECT ticket_id, session_id, listener_pid FROM sessions WHERE listener_pid IS NOT NULL ORDER BY rowid',
    )
    .all()
    .filter((row) => isAlive(row.listener_pid))
    .map((row) => `${row.ticket_id}:${row.session_id}:${row.listener_pid}`)
    .join(' ');
}

interface ListenerRow extends ListenerState {
  ticket_id: string;
}

// When the stretch the session is in started, for each of the tickets it has one on.
function stretchStarts(store: Store, ticketIds: string[], sessionId: string, now: Date): string[] {
  const rows = listenerRows(store, ticketIds, sessionId);
  return rows.flatMap((row) => (continues(row, now) && row.listening_since ? [row.listening_since] : []));
}

function listenerRows(store: Store, ticketIds: string[], sessionId: string): ListenerRow[] {
  return store.db
    .query<ListenerRow, [string, string]>(
      `SELECT ticket_id, listener_pid, listening_since, last_seen_at FROM sessions
       WHERE session_id = ? AND ticket_id IN (SELECT value FROM json_each(?))`,
    )
    .all(sessionId, JSON.stringify(ticketIds));
}

function continues(state: ListenerState, now: Date): boolean {
  return state.listening_since !== null && now.getTime() - Date.parse(state.last_seen_at) < RESTART_WITHIN_MS;
}
