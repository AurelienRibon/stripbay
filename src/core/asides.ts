import { USER } from './context';
import { nowIso, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { eventRef } from './event-refs';
import { getEvent, insertEvent } from './events';
import { lastSessionId } from './sessions';
import { getTicket } from './tickets';
import type { NewAside, TicketEvent } from './types';
import { requireText } from './validate';

// A side question of the owner to the agent of a ticket, as /btw in Claude Code: a copy of the conversation of its
// session answers once, from what that conversation holds, without a tool. The session itself is told nothing: it
// is not woken up, its claim says nothing of the question, its transcript does not change, and the ticket keeps its
// status. The question and its answer stay in the timeline. The server answers what waits (server/asides.ts).

// What the copy of the session reads.
export interface AsideBrief {
  ticketId: string;
  sessionId: string; // the session whose conversation answers
  cwd: string; // where that session resumes from, empty when the ticket forgot the session since
  question: string; // markdown
  earlier: AsideExchange[]; // what was asked on the side before on the ticket, oldest first: a follow-up reads on it
}

export interface AsideExchange {
  question: string;
  answer: string;
}

// A side question waiting for its answer.
export interface PendingAside extends AsideBrief {
  eventId: number;
}

// Answers a side question from a copy of the session, in markdown. `copyId`: the session id the copy runs under.
export type AsideAnswerer = (brief: AsideBrief, copyId: string) => Promise<string>;

// The exchanges a follow-up reads on: the last ones of the ticket.
const EARLIER_MAX = 10;

// Asks the session that worked on the ticket last, the one a word of the owner would wake up.
export function askAside(store: Store, ref: string, input: NewAside): TicketEvent {
  const title = requireText(input.title, 'Question');
  const eventId = writeTx(store, () => {
    const ticket = getTicket(store, ref);
    const sessionId = lastSessionId(store, ticket.id);
    if (!sessionId) {
      throw new StripbayError('conflict', `${ticket.id} has no agent to ask: no session worked on it yet`);
    }
    const id = insertEvent(store, ticket.id, { kind: 'aside', title, body: input.body }, USER, nowIso());
    store.db.query('INSERT INTO asides (event_id, session_id) VALUES (?, ?)').run(id, sessionId);
    return id;
  });
  return getEvent(store, eventId);
}

// Asks again a side question that got no answer, of the same session.
export function askAgain(store: Store, eventId: number): TicketEvent {
  return writeTx(store, () => {
    const { aside } = getEvent(store, eventId);
    if (!aside) throw new StripbayError('not_found', `${eventRef(eventId)} is no side question`);
    if (aside.answer !== null) throw new StripbayError('conflict', `${eventRef(eventId)} has its answer already`);
    store.db.query('UPDATE asides SET asking = 1, error = NULL WHERE event_id = ?').run(eventId);
    return getEvent(store, eventId);
  });
}

// The side questions waiting for their answer, oldest first.
export function pendingAsides(store: Store): PendingAside[] {
  const rows = store.db
    .query<PendingRow, []>(
      `SELECT a.event_id, a.session_id, e.ticket_id, e.title, e.body, s.cwd
       FROM asides a JOIN events e ON e.id = a.event_id
         LEFT JOIN sessions s ON s.ticket_id = e.ticket_id AND s.session_id = a.session_id
       WHERE a.asking = 1 ORDER BY a.event_id`,
    )
    .all();
  return rows.map((row) => ({
    eventId: row.event_id,
    ticketId: row.ticket_id,
    sessionId: row.session_id,
    cwd: row.cwd ?? '',
    question: wordsOf(row),
    earlier: exchangesBefore(store, row.ticket_id, row.event_id),
  }));
}

// The answer came: the question waits for none anymore.
export function setAsideAnswer(store: Store, eventId: number, answer: string): void {
  store.db.query('UPDATE asides SET answer = ?, error = NULL, asking = 0 WHERE event_id = ?').run(answer, eventId);
}

// No answer came, and why: the owner may ask again.
export function setAsideError(store: Store, eventId: number, error: string): void {
  store.db.query('UPDATE asides SET error = ?, asking = 0 WHERE event_id = ?').run(error, eventId);
}

interface PendingRow extends WordsRow {
  event_id: number;
  session_id: string;
  ticket_id: string;
  cwd: string | null;
}

// The owner's words, written as a comment is: a first line, then the rest.
interface WordsRow {
  title: string;
  body: string;
}

function exchangesBefore(store: Store, ticketId: string, eventId: number): AsideExchange[] {
  return store.db
    .query<WordsRow & { answer: string }, [string, number]>(
      `SELECT e.title, e.body, a.answer FROM asides a JOIN events e ON e.id = a.event_id
       WHERE e.ticket_id = ? AND a.event_id < ? AND a.answer IS NOT NULL ORDER BY a.event_id`,
    )
    .all(ticketId, eventId)
    .slice(-EARLIER_MAX)
    .map((row) => ({ question: wordsOf(row), answer: row.answer }));
}

function wordsOf({ title, body }: WordsRow): string {
  return body ? `${title}\n\n${body}` : title;
}
