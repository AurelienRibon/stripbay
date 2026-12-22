import { z } from 'zod';
import type { Store } from './db';
import type { Conclusion, ConclusionContent, Ticket } from './types';

// The conclusion of a ticket closed as done, as Stripbay keeps it: its side effects (a server deployed, a constant
// set in production, a service restarted, an app sent) and what it left to do, told at its top so the owner makes
// sure he forgets nothing outside the code, without reading the timeline down to its end. A language model writes
// it (conclude.ts says when, and from what), and the last one written stays until the next replaces it.
// A ticket closed before Stripbay wrote them, or before they told side effects, has none until the owner asks.

// What a conclusion was written from: something new since then calls for another.
export interface ConclusionBasis {
  entryId: number; // the last entry of its timeline: what people and agents wrote, 0 without one
  deliveries: string; // when it closed, and where its pull requests and its branch stood
  saidUntil: string | null; // the last words of its agent read in its conversation, null when it said nothing
}

// A conclusion as stored, with what it was written from: null until a first try ended.
export interface KeptConclusion extends Omit<Conclusion, 'pending'> {
  basis: ConclusionBasis | null;
  asked: boolean; // the owner asked for it: it is written without waiting for the ticket to rest
}

export const CONCLUSION = z.object({
  effects: z.array(z.string()),
  left: z.array(z.string()),
}) satisfies z.ZodType<ConclusionContent>;

const MAX_EFFECTS = 8;
const MAX_LEFT = 4;

// A ticket closed as done is due its conclusion. Runs inside the caller's transaction.
export function expectConclusion(store: Store, ticketId: string): void {
  store.db.query('INSERT OR IGNORE INTO conclusions (ticket_id) VALUES (?)').run(ticketId);
}

// The owner asks for the conclusion of a closed ticket: its first when it closed before Stripbay wrote them, or
// another try.
export function requestConclusion(store: Store, ticketId: string): void {
  store.db
    .query(
      `INSERT INTO conclusions (ticket_id, asked) VALUES (?, 1)
       ON CONFLICT (ticket_id) DO UPDATE SET asked = 1, error = NULL`,
    )
    .run(ticketId);
}

// Whether the owner waits for a conclusion he asked for.
export function isConclusionAsked(store: Store): boolean {
  return store.db.query('SELECT 1 FROM conclusions WHERE asked = 1 LIMIT 1').get() !== null;
}

// The conclusion shown on the ticket: only while it is done. The one of an earlier close stays kept meanwhile.
export function conclusionOf(store: Store, ticket: Pick<Ticket, 'id' | 'status' | 'closedAt'>): Conclusion | null {
  if (ticket.status !== 'done') return null;
  const kept = keptConclusion(store, ticket.id);
  if (!kept) return null;
  const { content, writtenAt, error } = kept;
  // Never written, or closed again since: the next one comes by itself, when the ticket has anything to conclude.
  const outdated = writtenAt === null || (ticket.closedAt !== null && writtenAt < ticket.closedAt);
  return { content, writtenAt, error, pending: kept.asked || (outdated && hasEntries(store, ticket.id)) };
}

export function keptConclusion(store: Store, ticketId: string): KeptConclusion | null {
  const row = store.db.query<ConclusionRow, [string]>('SELECT * FROM conclusions WHERE ticket_id = ?').get(ticketId);
  return row ? toKept(row) : null;
}

// A try ended: what the model wrote, or why it wrote nothing. A failure leaves the conclusion written before, and
// is not tried again until something new is told of the ticket, or the owner asks.
export function saveConclusion(
  store: Store,
  ticketId: string,
  basis: ConclusionBasis,
  written: { content: ConclusionContent } | { error: string },
  at: string,
): void {
  const content = 'content' in written ? JSON.stringify(written.content) : null;
  const error = 'error' in written ? written.error : null;
  store.db
    .query(
      `UPDATE conclusions SET content = coalesce(?, content), error = ?, written_at = ?, asked = 0,
         entry_id = ?, deliveries = ?, said_until = ?
       WHERE ticket_id = ?`,
    )
    .run(content, error, at, basis.entryId, basis.deliveries, basis.saidUntil, ticketId);
}

// What the model wrote, tidied: no empty line, no list longer than the top of a ticket holds.
export function tidyConclusion(written: ConclusionContent): ConclusionContent {
  return { effects: lines(written.effects, MAX_EFFECTS), left: lines(written.left, MAX_LEFT) };
}

// Whether anybody wrote on the ticket: one closed as it was created has nothing to conclude.
function hasEntries(store: Store, ticketId: string): boolean {
  const found = store.db
    .query<{ found: number }, [string]>(
      `SELECT 1 AS found FROM events WHERE ticket_id = ? AND kind NOT IN ('system', 'aside') LIMIT 1`,
    )
    .get(ticketId);
  return found !== null;
}

// The conclusion as plain text, for who reads the ticket as text: an agent, the model that writes the next one.
export function formatConclusion(content: ConclusionContent): string {
  const effects = listed('Side effects', content.effects) || 'No side effect.';
  const left = listed('Left to do', content.left) || 'Nothing left to do.';
  return [effects, left].join('\n\n');
}

function listed(name: string, items: string[]): string {
  return items.length ? [`${name}:`, ...items.map((item) => `- ${item}`)].join('\n') : '';
}

function lines(items: string[], max: number): string[] {
  return items
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, max);
}

function toKept(row: ConclusionRow): KeptConclusion {
  const { entry_id: entryId, deliveries, said_until: saidUntil } = row;
  return {
    content: parseContent(row.content),
    writtenAt: row.written_at,
    error: row.error,
    asked: row.asked === 1,
    basis: entryId !== null && deliveries !== null ? { entryId, deliveries, saidUntil } : null,
  };
}

function parseContent(json: string | null): ConclusionContent | null {
  if (json === null) return null;
  const parsed = CONCLUSION.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : null;
}

interface ConclusionRow {
  ticket_id: string;
  content: string | null;
  error: string | null;
  written_at: string | null;
  entry_id: number | null;
  deliveries: string | null;
  said_until: string | null;
  asked: number;
}
