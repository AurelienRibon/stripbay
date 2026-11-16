import { homedir } from 'node:os';
import { nowIso, writeTx, type Store } from './db';
import { DocketError } from './errors';
import type { JournalEntry, JournalKind, JournalSource } from './types';

// Docket's own journal: what the server does in the background, and the problems it meets. Read on the Journal
// page and with `docket journal`, to debug Docket.

// What a piece of background work tells the journal.
export interface JournalNote {
  source: JournalSource;
  kind: JournalKind;
  title: string;
  detail?: string;
  ticketId?: string | null;
}

export interface JournalFilter {
  problemsOnly?: boolean;
  since?: string; // ISO: what happened at or after it
  source?: JournalSource;
  limit: number;
}

const KEEP_MS = 14 * 24 * 60 * 60_000;
const KEEP_ROWS = 5000;

// Writes a note in the journal, and lets the oldest entries go. A problem that is the last word of its source on
// the same ticket already is counted on that entry, which comes up to now: a fetch failing every minute is one line.
// The journal never stops the work it tells of: a note it cannot write goes to the server log.
export function recordJournal(store: Store, note: JournalNote, at: string = nowIso()): void {
  try {
    writeTx(store, () => {
      const ticketId = existingTicket(store, note.ticketId ?? null);
      const last = lastOfSource(store, note.source, ticketId);
      if (last && note.kind === 'problem' && last.kind === 'problem' && last.title === note.title) {
        store.db
          .query('UPDATE docket_journal SET count = count + 1, at = ?, detail = ? WHERE id = ?')
          .run(at, note.detail ?? '', last.id);
      } else {
        store.db
          .query(
            `INSERT INTO docket_journal (source, kind, title, detail, ticket_id, first_at, at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(note.source, note.kind, note.title, note.detail ?? '', ticketId, at, at);
      }
      purge(store, at);
    });
  } catch (error) {
    console.error(`Not journaled (${note.source}: ${note.title}):`, error);
  }
}

// The latest entries first.
export function listJournal(store: Store, filter: JournalFilter): JournalEntry[] {
  return store.db
    .query<JournalRow, [number, string | null, string | null, number]>(
      `${SELECT_ENTRIES}
       WHERE (?1 = 0 OR j.kind = 'problem') AND (?2 IS NULL OR j.at >= ?2) AND (?3 IS NULL OR j.source = ?3)
       ORDER BY j.at DESC, j.id DESC LIMIT ?4`,
    )
    .all(filter.problemsOnly ? 1 : 0, filter.since ?? null, filter.source ?? null, filter.limit)
    .map(toEntry);
}

export function getJournalEntry(store: Store, id: number): JournalEntry {
  const row = store.db.query<JournalRow, [number]>(`${SELECT_ENTRIES} WHERE j.id = ?`).get(id);
  if (!row) throw new DocketError('not_found', `Journal entry #${id} not found`);
  return toEntry(row);
}

// Changes with every note written, counted ones included: the pages are told when it does.
export function journalSignature(store: Store): string {
  const row = store.db
    .query<{ id: number; at: string; count: number }, []>(
      'SELECT id, at, count FROM docket_journal ORDER BY at DESC, id DESC LIMIT 1',
    )
    .get();
  return row ? `${row.id}@${row.at}#${row.count}` : '';
}

// All a failure says: its message, then the output of the tool behind it when there is more.
export function failureDetail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const detail = error instanceof DocketError ? error.detail : '';
  return detail && detail !== message ? `${message}\n\n${detail}` : message;
}

// A folder as the owner reads it: ~/Dev/stoic.
export function homePath(path: string): string {
  const home = homedir();
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

interface JournalRow {
  id: number;
  source: JournalSource;
  kind: JournalKind;
  title: string;
  detail: string;
  ticket_id: string | null;
  ticket_title: string | null;
  count: number;
  first_at: string;
  at: string;
}

const SELECT_ENTRIES = `SELECT j.*, t.title AS ticket_title FROM docket_journal j LEFT JOIN tickets t ON t.id = j.ticket_id`;

// A note about a ticket deleted meanwhile is kept, about no ticket.
function existingTicket(store: Store, ticketId: string | null): string | null {
  if (ticketId === null) return null;
  return store.db.query<{ id: string }, [string]>('SELECT id FROM tickets WHERE id = ?').get(ticketId)?.id ?? null;
}

function lastOfSource(store: Store, source: JournalSource, ticketId: string | null): JournalRow | null {
  return store.db
    .query<JournalRow, [string, string | null]>(
      `SELECT *, NULL AS ticket_title FROM docket_journal WHERE source = ? AND ticket_id IS ?
       ORDER BY at DESC, id DESC LIMIT 1`,
    )
    .get(source, ticketId);
}

function purge(store: Store, now: string): void {
  const oldest = new Date(Date.parse(now) - KEEP_MS).toISOString();
  store.db
    .query(
      `DELETE FROM docket_journal
       WHERE at < ? OR id IN (SELECT id FROM docket_journal ORDER BY at DESC, id DESC LIMIT -1 OFFSET ${KEEP_ROWS})`,
    )
    .run(oldest);
}

function toEntry(row: JournalRow): JournalEntry {
  return {
    id: row.id,
    source: row.source,
    kind: row.kind,
    title: row.title,
    detail: row.detail,
    ticketId: row.ticket_id,
    ticketTitle: row.ticket_title,
    count: row.count,
    firstAt: row.first_at,
    at: row.at,
  };
}
