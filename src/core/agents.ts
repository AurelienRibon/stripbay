import { inferApp } from './apps';
import type { Store } from './db';
import { hearsOwner } from './listeners';
import { BUSY, type LiveMap, type RunningSession } from './live';
import { prsByTicket } from './prs';
import type { Agent, AgentEntry, AgentTicket, EventKind, LiveState, PullRequest, TicketStatus } from './types';

// How long a session that ended stays among the agents. One that still holds a ticket stays for good.
const ENDED_SHOWN_MS = 24 * 3_600_000;

// The tickets of a session as its agent lists them: the open ones first, then the last written on.
const TICKET_ORDER = "t.status IN ('done', 'dropped'), s.last_seen_at DESC, s.rowid DESC";

// The agents worth a look: every Claude Code session running on this machine, tracked by a ticket or not, and
// those that are gone but worked lately or still hold a ticket in doing. The last one heard from first.
export function listAgents(store: Store, live: LiveMap, now: number = Date.now()): Agent[] {
  const endedSince = new Date(now - ENDED_SHOWN_MS).toISOString();
  const rows = Map.groupBy(ticketRows(store, [...live.keys()], endedSince), (row) => row.session_id);
  const sessionIds = [...new Set([...live.keys(), ...rows.keys()])];
  const known: Known = {
    prs: prsByTicket(store, [...new Set([...rows.values()].flat().map((row) => row.id))]),
    entries: lastEntries(store, sessionIds),
    launched: launchedAmong(store, sessionIds),
  };
  return sessionIds
    .map((id) => toAgent(store, id, rows.get(id) ?? [], live.get(id), known))
    .sort((a, b) => b.activeAt.localeCompare(a.activeAt));
}

// How many agents are working on a turn right now in each app, by App.key. An agent counts for the app the
// Agents page shows it in.
export function workingByApp(store: Store, live: LiveMap): Map<string, number> {
  const busy = [...live.values()].filter((session) => session.status === BUSY);
  const firstApps = firstTicketApps(store, busy);
  const counts = new Map<string, number>();
  for (const { sessionId, cwd } of busy) {
    const app = agentApp(store, firstApps.get(sessionId), cwd);
    if (app) counts.set(app, (counts.get(app) ?? 0) + 1);
  }
  return counts;
}

// What the database tells about the sessions, read once for all of them.
interface Known {
  prs: Map<string, PullRequest[]>; // by ticket id
  entries: Map<string, AgentEntry>; // by session id
  launched: Set<string>;
}

// A ticket a session worked on, with what the session said of itself the last time it wrote on it.
interface TicketRow {
  session_id: string;
  cwd: string;
  branch: string | null;
  name: string | null;
  last_seen_at: string;
  listener_pid: number | null;
  listening_since: string | null;
  id: string;
  app: string;
  title: string;
  status: TicketStatus;
  claimed: number; // 0 or 1
}

// The tickets of the sessions to show, for each session the open ones first, then the last written on.
function ticketRows(store: Store, running: string[], endedSince: string): TicketRow[] {
  return store.db
    .query<TicketRow, [string, string]>(
      `SELECT s.session_id, s.cwd, s.branch, s.name, s.last_seen_at, s.listener_pid, s.listening_since,
         t.id, t.app, t.title, t.status, t.claimed_session IS s.session_id AS claimed
       FROM sessions s JOIN tickets t ON t.id = s.ticket_id
       WHERE s.session_id IN (
         SELECT value FROM json_each(?)
         UNION SELECT session_id FROM sessions WHERE last_seen_at >= ?
         UNION SELECT claimed_session FROM tickets WHERE claimed_session IS NOT NULL)
       ORDER BY ${TICKET_ORDER}`,
    )
    .all(JSON.stringify(running), endedSince);
}

// The app of the first ticket of each session that has one, by session id.
function firstTicketApps(store: Store, sessions: RunningSession[]): Map<string, string> {
  const rows = store.db
    .query<{ session_id: string; app: string }, [string]>(
      `SELECT s.session_id, t.app FROM sessions s JOIN tickets t ON t.id = s.ticket_id
       WHERE s.session_id IN (SELECT value FROM json_each(?)) ORDER BY ${TICKET_ORDER}`,
    )
    .all(JSON.stringify(sessions.map((session) => session.sessionId)));
  const apps = new Map<string, string>();
  for (const row of rows) if (!apps.has(row.session_id)) apps.set(row.session_id, row.app);
  return apps;
}

// The app an agent belongs to: the one of its first ticket, else the one of the folder it runs in.
function agentApp(store: Store, firstTicketApp: string | undefined, cwd: string): string | null {
  return firstTicketApp ?? inferApp(store, cwd)?.key ?? null;
}

function toAgent(
  store: Store,
  sessionId: string,
  rows: TicketRow[],
  running: RunningSession | undefined,
  known: Known,
): Agent {
  const latest = rows.reduce<TicketRow | undefined>(
    (last, row) => (last && last.last_seen_at >= row.last_seen_at ? last : row),
    undefined,
  );
  const cwd = running?.cwd ?? latest?.cwd ?? '';
  return {
    sessionId,
    name: running?.name ?? latest?.name ?? null,
    cwd,
    app: agentApp(store, rows[0]?.app, cwd),
    branch: latest?.branch ?? null,
    live: running ? liveState(running) : null,
    launched: known.launched.has(sessionId),
    activeAt: later(running?.updatedAt ?? '', latest?.last_seen_at ?? ''),
    tickets: rows.map((row) => toTicket(row, known.prs.get(row.id) ?? [], running)),
    lastEntry: known.entries.get(sessionId) ?? null,
  };
}

// What a running session tells beyond its id, its folder and its last sign of life, which the agent carries.
function liveState({ sessionId, cwd, updatedAt, ...state }: RunningSession): LiveState {
  return state;
}

function toTicket(row: TicketRow, prs: PullRequest[], running: RunningSession | undefined): AgentTicket {
  return {
    id: row.id,
    app: row.app,
    title: row.title,
    status: row.status,
    claimed: row.claimed === 1,
    listening: hearsOwner(row, running),
    prs,
  };
}

function later(a: string, b: string): string {
  return a > b ? a : b;
}

// The last journal entry each session wrote, on any ticket.
function lastEntries(store: Store, sessionIds: string[]): Map<string, AgentEntry> {
  const rows = store.db
    .query<{ session_id: string; ticket_id: string; kind: EventKind; title: string; created_at: string }, [string]>(
      `SELECT session_id, ticket_id, kind, title, created_at FROM events WHERE id IN (
         SELECT max(id) FROM events
         WHERE kind != 'system' AND session_id IN (SELECT value FROM json_each(?)) GROUP BY session_id)`,
    )
    .all(JSON.stringify(sessionIds));
  return new Map(
    rows.map((row) => [
      row.session_id,
      { ticketId: row.ticket_id, kind: row.kind, title: row.title, createdAt: row.created_at },
    ]),
  );
}

function launchedAmong(store: Store, sessionIds: string[]): Set<string> {
  const rows = store.db
    .query<{ session_id: string }, [string]>(
      'SELECT session_id FROM launched_sessions WHERE session_id IN (SELECT value FROM json_each(?))',
    )
    .all(JSON.stringify(sessionIds));
  return new Set(rows.map((row) => row.session_id));
}
