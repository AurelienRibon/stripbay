import type { Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { eventRef } from './event-refs';
import { getEvent, insertEvent, listEvents } from './events';
import { endedTitle, isOpenRequest } from './request-rules';
import { recordAgent } from './sessions';
import type { RequestVerdict, TicketEvent } from './types';

// A request is what an agent needs the owner for while it goes on with the rest of the ticket: a command its
// sandbox refuses, a secret, an access. It calls for him, a raised hand on the ticket, until it is handled: he
// did it or said why not, or the agent no longer needs him.

// SQL condition of an event that is a request still calling, for the events table under `alias`.
export function openRequestSql(alias: string): string {
  return `${alias}.kind = 'request' AND ${alias}.handled_at IS NULL`;
}

// Oldest first.
export function openRequests(store: Store, ticketId: string): TicketEvent[] {
  return listEvents(store, ticketId).filter(isOpenRequest);
}

// Ends a request and journals it: the timeline shows who lowered the hand, and the claim of the agent tells
// it when the owner did. `note`: what the agent says unblocked it. `verdict`: what the owner says of the call
// auto mode refused, when the request is of one. `at`: when it ends, that of the comment the owner answers it with:
// the same time tells his answer apart from words he wrote before it (owner-actions.ts).
export function handleRequest(
  store: Store,
  eventId: number,
  caller: Caller,
  note = '',
  verdict: RequestVerdict | null = null,
  at = nowIso(),
): TicketEvent {
  return writeTx(store, () => {
    const request = getEvent(store, eventId);
    if (request.kind !== 'request') throw new StripbayError('invalid', `${eventRef(eventId)} is not a request`);
    if (request.handled) throw new StripbayError('conflict', `Request ${eventRef(eventId)} is handled already`);
    if (verdict && !request.denied) {
      throw new StripbayError(
        'invalid',
        `Request ${eventRef(eventId)} is not of a call auto mode refused: nothing to be ${verdict}`,
      );
    }
    recordAgent(store, request.ticketId, caller, at);
    store.db.query('UPDATE events SET handled_at = ?, handled_by = ? WHERE id = ?').run(at, caller.author, eventId);
    if (verdict) setVerdict(store, eventId, verdict);
    const title = endedTitle(request, verdict ?? 'handled');
    insertEvent(store, request.ticketId, { kind: 'system', title, body: note }, caller, at);
    return getEvent(store, eventId);
  });
}

// The owner's verdict on the call auto mode refused (denied.ts).
function setVerdict(store: Store, eventId: number, verdict: RequestVerdict): void {
  store.db.query('UPDATE denied_calls SET allowed = ? WHERE event_id = ?').run(verdict === 'allowed' ? 1 : 0, eventId);
}

// A dropped ticket calls for nobody: its requests end with it, the status change tells why. Runs inside the
// caller's transaction.
export function endRequests(store: Store, ticketId: string, caller: Caller, at: string): void {
  store.db
    .query(`UPDATE events SET handled_at = ?, handled_by = ? WHERE ticket_id = ? AND ${openRequestSql('events')}`)
    .run(at, caller.author, ticketId);
}

// An agent deleted from the ticket needs the owner for nothing anymore. Runs inside the caller's transaction.
export function endAgentRequests(store: Store, ticketId: string, sessionId: string, at: string): void {
  store.db
    .query(
      `UPDATE events SET handled_at = ?, handled_by = 'agent'
       WHERE ticket_id = ? AND session_id = ? AND ${openRequestSql('events')}`,
    )
    .run(at, ticketId, sessionId);
}
