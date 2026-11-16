import type { Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { DocketError } from './errors';
import { getEvent, insertEvent, listEvents } from './events';
import { recordAgent } from './sessions';
import type { TicketEvent } from './types';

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

export function isOpenRequest(event: TicketEvent): boolean {
  return event.kind === 'request' && event.handled === null;
}

// Ends a request and journals it: the timeline shows who lowered the hand, and the claim of the agent tells
// it when the owner did. `note`: what the agent says unblocked it.
export function handleRequest(store: Store, eventId: number, caller: Caller, note = ''): TicketEvent {
  return writeTx(store, () => {
    const request = getEvent(store, eventId);
    if (request.kind !== 'request') throw new DocketError('invalid', `#${eventId} is not a request`);
    if (request.handled) throw new DocketError('conflict', `Request #${eventId} is handled already`);
    const at = nowIso();
    recordAgent(store, request.ticketId, caller, at);
    store.db.query('UPDATE events SET handled_at = ?, handled_by = ? WHERE id = ?').run(at, caller.author, eventId);
    const news = { kind: 'system' as const, title: `${HANDLED}${request.title}`, body: note };
    insertEvent(store, request.ticketId, news, caller, at);
    return getEvent(store, eventId);
  });
}

// A dropped ticket calls for nobody: its requests end with it, the status change tells why. Runs inside the
// caller's transaction.
export function endRequests(store: Store, ticketId: string, caller: Caller, at: string): void {
  store.db
    .query(`UPDATE events SET handled_at = ?, handled_by = ? WHERE ticket_id = ? AND ${openRequestSql('events')}`)
    .run(at, caller.author, ticketId);
}

// The title of the request an event says was handled, null for any other event.
export function handledRequestTitle(event: TicketEvent): string | null {
  return event.kind === 'system' && event.title.startsWith(HANDLED) ? event.title.slice(HANDLED.length) : null;
}

const HANDLED = 'Request handled: ';
