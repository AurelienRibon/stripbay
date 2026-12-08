import type { Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { insertEvent } from './events';
import { isWaitingStatus } from './status-rules';
import { getTicket } from './tickets';
import { WAITING_REASON_MAX, type Ticket } from './types';

// The owner sets a ticket in review or blocked aside while it waits on someone else: a colleague's review of its
// pull request, an answer from outside. It keeps its status and its agent is told nothing: it only stops calling
// for him, until he takes it back or its status changes (changeStatus, tickets.ts).

const WAITING = 'Waiting';
export const NO_LONGER_WAITING = 'No longer waiting';

// Sets the ticket aside, or changes what it waits for: it waits since the first time all the same.
export function setWaiting(store: Store, ref: string, reason: string, caller: Caller): Ticket {
  return writeTx(store, () => {
    const ticket = getTicket(store, ref);
    checkCanWait(ticket, caller);
    const line = waitingReason(reason);
    if (ticket.waiting?.reason === line) return ticket;
    const at = nowIso();
    store.db
      .query('UPDATE tickets SET waiting = ?, waiting_since = coalesce(waiting_since, ?) WHERE id = ?')
      .run(line, at, ticket.id);
    insertEvent(store, ticket.id, { kind: 'system', title: waitingTitle(line) }, caller, at);
    return getTicket(store, ticket.id);
  });
}

// The ticket calls for the owner again. Nothing to do for one that does not wait.
export function stopWaiting(store: Store, ref: string, caller: Caller): Ticket {
  return writeTx(store, () => {
    const ticket = getTicket(store, ref);
    if (!ticket.waiting) return ticket;
    checkOwner(caller);
    const at = nowIso();
    store.db.query('UPDATE tickets SET waiting = NULL, waiting_since = NULL WHERE id = ?').run(ticket.id);
    insertEvent(store, ticket.id, { kind: 'system', title: NO_LONGER_WAITING }, caller, at);
    return getTicket(store, ticket.id);
  });
}

// What the title of a system event says the ticket waits for since then, empty when the owner gave no reason:
// null for any other title.
export function waitingSince(title: string): string | null {
  if (title === WAITING) return '';
  return title.startsWith(`${WAITING}: `) ? title.slice(WAITING.length + 2) : null;
}

// "Waiting: the colleague's review of the PR", or "Waiting" when the owner gave no reason.
function waitingTitle(reason: string): string {
  return reason ? `${WAITING}: ${reason}` : WAITING;
}

// A reminder of the owner's own: an agent asks with `blocked`, and hands its work over with `done`.
function checkCanWait(ticket: Ticket, caller: Caller): void {
  checkOwner(caller);
  if (!isWaitingStatus(ticket.status)) {
    throw new StripbayError(
      'conflict',
      `${ticket.id} is in ${ticket.status}: only a ticket in review or blocked waits on someone else`,
    );
  }
}

function checkOwner(caller: Caller): void {
  if (caller.author !== 'user') {
    throw new StripbayError('invalid', 'Only the owner sets a ticket aside as waiting: tell him what it waits for');
  }
}

// Typed or pasted on several lines, it still reads as one.
function waitingReason(reason: string): string {
  const line = reason.replace(/\s+/g, ' ').trim();
  if (line.length > WAITING_REASON_MAX) {
    throw new StripbayError(
      'invalid',
      `Say what it waits for in one short line, ${WAITING_REASON_MAX} characters at most`,
    );
  }
  return line;
}
