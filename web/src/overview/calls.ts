import { isOpenRequest } from '../../../src/core/request-rules';
import type { TicketDetail, TicketEvent } from '../../../src/core/types';

// What waits on the owner in "Needs you": a ticket by its status (a question, work to review, an approved pull
// request Docket could not merge), or a request of its agent, whatever the status.
export interface Call {
  ticket: TicketDetail;
  request: TicketEvent | null; // null when the ticket itself waits
}

// In the order the owner should see them: an agent stopped on him first, then one that works on but needs him,
// then approved work that is stuck, then work to validate.
export const CALL_KINDS = ['question', 'request', 'unmerged', 'review'] as const;
export type CallKind = (typeof CALL_KINDS)[number];

export function callKind({ ticket, request }: Call): CallKind {
  if (request) return 'request';
  if (ticket.status === 'blocked') return 'question';
  return ticket.status === 'review' ? 'review' : 'unmerged';
}

// The calls of the tickets given, sorted, the most recent first in each kind. `waiting` holds the ids of the
// tickets that wait by their status: the others are there for their requests only.
export function callsOf(tickets: TicketDetail[], waiting: ReadonlySet<string>): Call[] {
  const calls = tickets.flatMap((ticket): Call[] => [
    ...ticket.events.filter(isOpenRequest).map((request) => ({ ticket, request })),
    ...(waiting.has(ticket.id) ? [{ ticket, request: null }] : []),
  ]);
  const rank = (call: Call) => CALL_KINDS.indexOf(callKind(call));
  return calls.sort((a, b) => rank(a) - rank(b) || calledAt(b).localeCompare(calledAt(a)));
}

function calledAt({ ticket, request }: Call): string {
  return request?.createdAt ?? ticket.updatedAt;
}
