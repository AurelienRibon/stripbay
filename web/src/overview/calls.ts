import { isOpenRequest } from '../../../src/core/request-rules';
import type { TicketDetail, TicketEvent } from '../../../src/core/types';

// What waits on the owner in "Needs you": a ticket by its status (a question, work to review, an approved pull
// request Stripbay could not merge), or a request of its agent, whatever the status.
export interface Call {
  ticket: TicketDetail;
  request: TicketEvent | null; // null when the ticket itself waits
}

export type CallKind = 'question' | 'request' | 'unmerged' | 'review';

// A call older than this folds behind the fresher ones.
const FRESH_MS = 3 * 24 * 60 * 60 * 1000;

export function callKind({ ticket, request }: Call): CallKind {
  if (request) return 'request';
  if (ticket.status === 'blocked') return 'question';
  return ticket.status === 'review' ? 'review' : 'unmerged';
}

// Names a call for good: a ticket has at most one call of its own, and one per request.
export function callKey({ ticket, request }: Call): string {
  return request ? `${ticket.id}/${request.id}` : ticket.id;
}

// The calls of the tickets given, the urgent tickets first, then the one that started waiting last. `waiting`
// holds the ids of the tickets that wait by their status: the others are there for their requests only.
export function callsOf(tickets: TicketDetail[], waiting: ReadonlySet<string>): Call[] {
  const calls = tickets.flatMap((ticket): Call[] => [
    ...ticket.events.filter(isOpenRequest).map((request) => ({ ticket, request })),
    ...(waiting.has(ticket.id) ? [{ ticket, request: null }] : []),
  ]);
  return calls.sort(
    (a, b) => Number(isUrgent(b)) - Number(isUrgent(a)) || waitingSince(b).localeCompare(waitingSince(a)),
  );
}

// What the agent wrote that the owner answers: its request, its last question, or its last summary. Null for
// a pull request that could not be merged: nobody wrote that.
export function pivotOf(call: Call): TicketEvent | null {
  if (call.request) return call.request;
  const kind = callKind(call);
  if (kind === 'unmerged') return null;
  return call.ticket.events.findLast((event) => event.kind === (kind === 'question' ? 'question' : 'summary')) ?? null;
}

// When the call started waiting. Not when its ticket last changed: a comment on it is no new call.
export function waitingSince(call: Call): string {
  return pivotOf(call)?.createdAt ?? call.ticket.updatedAt;
}

// The fresh calls, and the older ones that fold behind them: with nothing fresh, the old ones are all there is to
// do, and stay in sight. An urgent ticket never folds.
export function splitByAge(calls: Call[], at: number): { fresh: Call[]; older: Call[] } {
  const isFresh = (call: Call) => isUrgent(call) || at - Date.parse(waitingSince(call)) < FRESH_MS;
  const fresh = calls.filter(isFresh);
  return fresh.length ? { fresh, older: calls.filter((call) => !isFresh(call)) } : { fresh: calls, older: [] };
}

// What was journaled on the ticket besides what the call shows, oldest first: how it got there.
export function backstory(call: Call): TicketEvent[] {
  const pivot = pivotOf(call);
  return call.ticket.events.filter((event) => event.kind !== 'system' && event.id !== pivot?.id);
}

function isUrgent(call: Call): boolean {
  return call.ticket.priority === 'urgent';
}
