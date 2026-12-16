import { claudeProjectsDir } from './config';
import { conclusionOf, keptConclusion, requestConclusion, type ConclusionBasis } from './conclusions';
import { conversationSince } from './conversation';
import { writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { BUSY, type LiveMap } from './live';
import { hasPendingMerge } from './prs';
import { ticketSessions } from './sessions';
import { formatTicketDetail } from './ticket-text';
import { getTicket, getTicketDetail } from './tickets';
import type { AgentWords, Conclusion, ConclusionContent, TicketSession } from './types';

// Writing the conclusions of the closed tickets (conclusions.ts): which are due now, and what the model reads.
//
// A conclusion is written once the ticket is at rest: closed as done, nothing left for Stripbay to merge, and
// nothing new for a minute, on its timeline or from its agent. An agent often goes on once its ticket closed (it
// checks the merge, waits for a deploy, stops a preview) and tells it in its conversation only: these words are
// read with the timeline.
// It is written again each time something new is told of the ticket: an entry on its timeline, a pull request
// or a branch that changes state, another close, or more words of its agent in the twenty minutes that follow one
// of these. The one the owner asks for is written at once. A ticket closed with nothing written on it has none.
// The server writes what is due (server/conclusions.ts).

// What the model reads.
export interface ConclusionBrief {
  ticket: string; // the ticket as its agents read it: its facts, its description and its whole timeline
  said: AgentWords[]; // what its agent wrote in its conversation once the ticket closed, oldest first
  earlier: ConclusionContent | null; // the conclusion written before, from what was known then
}

// A conclusion to write now, with what it is written from.
export interface ConclusionToWrite {
  ticketId: string;
  basis: ConclusionBasis;
  brief: ConclusionBrief;
}

// Asks a language model for the conclusion. Null when it wrote none.
export type Concluder = (brief: ConclusionBrief) => Promise<ConclusionContent | null>;

// How long nothing new must come, on the timeline or from the agent, for the ticket to be at rest.
export const QUIET_MS = 60_000;
// How long after the close, or after an entry that came later, the words of the agent still tell of the ticket.
export const WRAP_UP_MS = 20 * 60_000;

// The last words of the agent the model reads, each cut short: they tell where it ended, not the whole work.
const SAID_MAX = 12;
const SAID_CHARS = 1500;
// A ticket longer than this is read without its middle: what it asked is at its start, how it ended at its end.
const TICKET_START_CHARS = 30_000;
const TICKET_END_CHARS = 120_000;

// The owner asks for the conclusion of a ticket closed as done: its first, or another try.
export function askConclusion(store: Store, ref: string): Conclusion | null {
  return writeTx(store, () => {
    const ticket = getTicket(store, ref);
    if (ticket.status !== 'done') {
      throw new StripbayError('conflict', `${ticket.id} is ${ticket.status}: only a ticket closed as done has one`);
    }
    requestConclusion(store, ticket.id);
    return conclusionOf(store, ticket);
  });
}

// The conclusions to write now: of the tickets that have something new to tell and are at rest, and those the
// owner asked for. `writing`: the tickets whose conclusion is being written, left out.
export function conclusionsToWrite(
  store: Store,
  live: LiveMap,
  writing: ReadonlySet<string> = new Set(),
  now: number = Date.now(),
  projectsDir: string = claudeProjectsDir(),
): ConclusionToWrite[] {
  return candidates(store, now).flatMap((candidate) => {
    if (writing.has(candidate.ticketId)) return [];
    // Before the conversation of its agent is read: these wait whatever it says.
    if (!candidate.asked && (isBlank(candidate) || hasPendingMerge(store, candidate.ticketId))) return [];
    const heard = wordsOfAgent(store, candidate, live, projectsDir);
    const basis = { entryId: candidate.entryId, deliveries: candidate.deliveries, saidUntil: lastAt(heard.said) };
    const due = candidate.asked || (isNews(candidate, heard, now) && isAtRest(candidate, heard, now));
    return due ? [{ ticketId: candidate.ticketId, basis, brief: briefOf(store, candidate.ticketId, heard.said) }] : [];
  });
}

// A closed ticket that may be due its conclusion, with where it stands and what its last conclusion read.
interface Candidate {
  ticketId: string;
  asked: boolean;
  closedAt: string;
  updatedAt: string; // the last time anything was written on it
  entryId: number; // its last entry: what people and agents wrote, not what Stripbay records. 0 without one
  toldAt: string; // when it was last told something: its close, or that entry when it came later
  deliveries: string;
  read: ConclusionBasis | null; // null until a first try ended
}

// What the agent that worked on the ticket last wrote in its conversation once it closed.
interface Heard {
  session: TicketSession | null;
  said: AgentWords[];
}

// Closed with nothing written on it: there is nothing to conclude.
function isBlank(candidate: Candidate): boolean {
  return candidate.read === null && candidate.entryId === 0;
}

// Whether something new is told since the last conclusion: all of it for a first one.
function isNews(candidate: Candidate, heard: Heard, now: number): boolean {
  const { read } = candidate;
  if (!read || candidate.entryId > read.entryId || candidate.deliveries !== read.deliveries) return true;
  const last = lastAt(heard.said);
  return isWrappingUp(candidate, heard, now) && last !== null && last > (read.saidUntil ?? '');
}

function isAtRest(candidate: Candidate, heard: Heard, now: number): boolean {
  const wrappingUp = isWrappingUp(candidate, heard, now);
  const stirredAt = wrappingUp ? later(candidate.updatedAt, lastAt(heard.said)) : candidate.updatedAt;
  if (now - Date.parse(stirredAt) < QUIET_MS) return false;
  return !(wrappingUp && heard.session?.live?.status === BUSY);
}

// Whether the agent may still be at it: soon after the ticket was last told something, and not on another ticket
// by now, where what it does and says is about that one.
function isWrappingUp(candidate: Candidate, heard: Heard, now: number): boolean {
  if (!heard.session || heard.session.claimedElsewhere) return false;
  return now - Date.parse(candidate.toldAt) <= WRAP_UP_MS;
}

// The words of the agent in the wrap-up that followed the close, and the one that followed the last entry when it
// came later: beyond, the session is on something else.
function wordsOfAgent(store: Store, candidate: Candidate, live: LiveMap, projectsDir: string): Heard {
  const [session = null] = ticketSessions(store, candidate.ticketId, live);
  if (!session) return { session, said: [] };
  const wrapUps = [candidate.closedAt, candidate.toldAt].map((start) => Date.parse(start));
  const said = conversationSince(session.sessionId, candidate.closedAt, projectsDir)
    .filter((entry) => entry.kind === 'reply')
    .filter(({ at }) => wrapUps.some((start) => Date.parse(at) - start <= WRAP_UP_MS && Date.parse(at) >= start))
    .map(({ at, text }) => ({ at, text }));
  return { session, said };
}

function briefOf(store: Store, ticketId: string, said: AgentWords[]): ConclusionBrief {
  // The instructions of the app tell its agents how to work, nothing of what this ticket came to. The conclusion
  // written before comes apart, as what it is.
  const detail = { ...getTicketDetail(store, ticketId, new Map()), agentInstructions: '', conclusion: null };
  return {
    ticket: withoutMiddle(formatTicketDetail(detail, store.home, 'all')),
    said: said.slice(-SAID_MAX).map(({ at, text }) => ({ at, text: cut(text.trim(), SAID_CHARS) })),
    earlier: keptConclusion(store, ticketId)?.content ?? null,
  };
}

// The tickets closed as done whose conclusion may be due: asked for, never written, with something new on their
// timeline or in their deliveries, or closed or written on so recently that their agent may still speak.
function candidates(store: Store, now: number): Candidate[] {
  const wrapUpStart = new Date(now - WRAP_UP_MS).toISOString();
  return store.db
    .query<CandidateRow, [string]>(
      `SELECT * FROM (${CANDIDATES_SQL})
       WHERE asked = 1 OR read_deliveries IS NULL OR entry_id > read_entry_id OR deliveries != read_deliveries
         OR updated_at >= ?`,
    )
    .all(wrapUpStart)
    .map((row) => ({
      ticketId: row.ticket_id,
      asked: row.asked === 1,
      closedAt: row.closed_at,
      updatedAt: row.updated_at,
      entryId: row.entry_id,
      toldAt: later(row.closed_at, row.entry_at),
      deliveries: row.deliveries,
      read:
        row.read_deliveries === null
          ? null
          : { entryId: row.read_entry_id ?? 0, deliveries: row.read_deliveries, saidUntil: row.read_said_until },
    }));
}

// Where a closed ticket stands, next to what its last conclusion read. Its deliveries in one line: when it closed,
// the state of each of its pull requests, and its branch once merged on this machine.
const CANDIDATES_SQL = `
  SELECT c.ticket_id, c.asked, t.closed_at, t.updated_at,
    coalesce(entry.id, 0) AS entry_id, entry.created_at AS entry_at,
    t.closed_at
      || coalesce((SELECT group_concat(' ' || p.url || ' ' || p.state, '' ORDER BY p.url)
           FROM ticket_prs l JOIN pull_requests p ON p.url = l.pr_url WHERE l.ticket_id = t.id), '')
      || coalesce((SELECT ' merged ' || m.merged_at FROM local_merges m
           WHERE m.ticket_id = t.id AND m.merged_at IS NOT NULL), '') AS deliveries,
    c.entry_id AS read_entry_id, c.deliveries AS read_deliveries, c.said_until AS read_said_until
  FROM conclusions c JOIN tickets t ON t.id = c.ticket_id
    LEFT JOIN events entry ON entry.id =
      (SELECT max(id) FROM events WHERE ticket_id = t.id AND kind NOT IN ('system', 'aside'))
  WHERE t.status = 'done' AND t.closed_at IS NOT NULL`;

interface CandidateRow {
  ticket_id: string;
  asked: number;
  closed_at: string;
  updated_at: string;
  entry_id: number;
  entry_at: string | null;
  deliveries: string;
  read_entry_id: number | null;
  read_deliveries: string | null;
  read_said_until: string | null;
}

function lastAt(said: AgentWords[]): string | null {
  return said.at(-1)?.at ?? null;
}

// The later of two times, the second of which may be missing.
function later(a: string, b: string | null): string {
  return b !== null && b > a ? b : a;
}

function withoutMiddle(text: string): string {
  if (text.length <= TICKET_START_CHARS + TICKET_END_CHARS) return text;
  const left = text.length - TICKET_START_CHARS - TICKET_END_CHARS;
  const gap = `\n\n[… ${left} characters of the timeline left out here …]\n\n`;
  return `${text.slice(0, TICKET_START_CHARS)}${gap}${text.slice(-TICKET_END_CHARS)}`;
}

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
