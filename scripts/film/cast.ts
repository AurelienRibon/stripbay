import { STRIPBAY, USER, type AgentCaller } from '../../src/core/context';
import { nowIso, openStore, writeTx, type Store } from '../../src/core/db';
import { changeStatus, deleteTicket, getTicket } from '../../src/core/tickets';
import type { TicketStatus } from '../../src/core/types';

// Moves the tickets of an app while a film of its list is shot, as their agents and its owner would, and brings each
// one back as the film found it: a film that loops ends on the picture it starts on. The server shows what is written
// here within a second, as it does what `stripbay` writes.

export interface Cast {
  // The moves of a beat, seen at once. `forget`: a ticket deleted with them, out of sight, its number given again.
  move(moves: Move[], forget?: string): void;
}

export interface Move {
  id: string;
  to: TicketStatus;
  by: 'agent' | 'owner';
}

// What a row shows of a ticket that a move changes.
interface Look {
  status: TicketStatus;
  updatedAt: string;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MARGIN_MS = 1000;

// Opened right before the film: the times of the rows hold still from then on, for a minute at least (holdTimes).
export function openCast(home: string, app: string): Cast {
  const store = openStore(home);
  holdTimes(store, app);
  const found = looksOf(store, app);
  return {
    move(moves, forget) {
      writeTx(store, () => {
        for (const move of moves) moveTicket(store, move, found.get(move.id));
        if (forget) forgetTicket(store, forget);
      });
    },
  };
}

// Back to the status the film found it in, the ticket takes back the time its row showed then.
function moveTicket(store: Store, { id, to, by }: Move, found: Look | undefined): void {
  const at = nowIso();
  changeStatus(store, getTicket(store, id), to, by === 'owner' ? USER : agentOf(store, id), at);
  const updatedAt = found?.status === to ? found.updatedAt : at;
  store.db.query('UPDATE tickets SET updated_at = ? WHERE id = ?').run(updatedAt, id);
}

// Deleted with no trace of it kept, and the next ticket of its app takes its number again: it has to be the last one
// created.
function forgetTicket(store: Store, id: string): void {
  const { app, seq } = getTicket(store, id);
  deleteTicket(store, id, STRIPBAY);
  const given = store.db.query('UPDATE apps SET next_seq = ? WHERE key = ? AND next_seq = ?').run(seq, app, seq + 1);
  if (given.changes !== 1) throw new Error(`${id} is not the last ticket of ${app}: its number cannot be given again`);
}

// A row says how long ago its ticket changed, "4 min ago", and the page reads the clock again every 30 s: one that
// would turn to "5 min ago" in the middle of the film would not loop. Each open ticket of the app is set back to the
// first moment its row reads as it does now, as web/src/lib/time.ts words it, and reads so for a minute or more.
function holdTimes(store: Store, app: string): void {
  const now = Date.now();
  const rows = store.db
    .query<{ id: string; updated_at: string }, [string]>(
      "SELECT id, updated_at FROM tickets WHERE app = ? AND status NOT IN ('done', 'dropped')",
    )
    .all(app);
  for (const { id, updated_at } of rows) {
    const age = now - Date.parse(updated_at);
    const held = new Date(now - firstAgeOfItsWords(age) - MARGIN_MS).toISOString();
    store.db.query('UPDATE tickets SET updated_at = ? WHERE id = ?').run(held, id);
  }
}

// The youngest age written the same words as this one: "just now" under 45 s, rounded minutes under an hour,
// rounded hours under a day. Older, the words change at midnight only.
function firstAgeOfItsWords(age: number): number {
  if (age < 45_000) return 0;
  if (age < HOUR) return Math.max(45_000, (Math.round(age / MINUTE) - 0.5) * MINUTE);
  if (age < DAY) return Math.max(HOUR, (Math.round(age / HOUR) - 0.5) * HOUR);
  return age;
}

function looksOf(store: Store, app: string): Map<string, Look> {
  const rows = store.db
    .query<{ id: string; status: TicketStatus; updated_at: string }, [string]>(
      'SELECT id, status, updated_at FROM tickets WHERE app = ?',
    )
    .all(app);
  return new Map(rows.map((row) => [row.id, { status: row.status, updatedAt: row.updated_at }]));
}

// The session that worked on the ticket last, as it signs what it does.
function agentOf(store: Store, ticketId: string): AgentCaller {
  const row = store.db
    .query<{ session_id: string; cwd: string; branch: string | null; name: string | null }, [string]>(
      'SELECT session_id, cwd, branch, name FROM sessions WHERE ticket_id = ? ORDER BY last_seen_at DESC LIMIT 1',
    )
    .get(ticketId);
  if (!row) throw new Error(`No agent worked on ${ticketId}`);
  return { author: 'agent', sessionId: row.session_id, cwd: row.cwd, branch: row.branch, name: row.name };
}
