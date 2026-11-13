import { callerSessionId, type Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { DocketError } from './errors';
import { insertEvent } from './events';
import type { LiveMap } from './live';
import { recordAgent, ticketSessions } from './sessions';
import { changeStatus, getTicket, priorityRankSql } from './tickets';
import type { Ticket, TicketType } from './types';

// Puts the ticket in `doing` for the caller. A ticket already in `doing` belongs to the session that
// claimed it: taking it from that session while it still runs requires `force`.
export function claimTicket(store: Store, ref: string, caller: Caller, live: LiveMap, force = false): Ticket {
  return writeTx(store, () => {
    const ticket = getTicket(store, ref);
    const at = nowIso();
    if (ticket.status === 'doing') takeOver(store, ticket, caller, live, force, at);
    else changeStatus(store, ticket, 'doing', caller, at);
    store.db.query('UPDATE tickets SET claimed_session = ? WHERE id = ?').run(callerSessionId(caller), ticket.id);
    recordAgent(store, ticket.id, caller, at);
    return getTicket(store, ticket.id);
  });
}

// Refuses an agent's journal entry or status change on a ticket that another running session holds:
// that session owns the work. The user is never refused, and `force` overrides.
export function checkNotHeld(store: Store, ref: string, caller: Caller, live: LiveMap, force: boolean): void {
  if (caller.author !== 'agent' || force) return;
  const ticket = getTicket(store, ref);
  const holder = ticket.status === 'doing' ? claimedSession(store, ticket.id) : null;
  if (holder === null || holder === caller.sessionId || !live.has(holder)) return;
  throw new DocketError(
    'conflict',
    `${ticket.id} is held by the running session ${describeHolder(store, ticket.id, holder, live)}: ` +
      'leave it a note with docket comment; --force only if the user asked you to take it over',
  );
}

// The running session that holds the ticket, described for a message; null when none does.
export function runningHolder(store: Store, ticket: Ticket, live: LiveMap): string | null {
  const holder = ticket.status === 'doing' ? claimedSession(store, ticket.id) : null;
  return holder !== null && live.has(holder) ? describeHolder(store, ticket.id, holder, live) : null;
}

// The first todo ticket of the app, by priority then seq.
export function findNext(store: Store, appKey: string, type?: TicketType): Ticket | null {
  const row = store.db
    .query<{ id: string }, [string, string | null, string | null]>(
      `SELECT id FROM tickets WHERE app = ? AND status = 'todo' AND (? IS NULL OR type = ?)
       ORDER BY ${priorityRankSql('priority')}, seq LIMIT 1`,
    )
    .get(appKey, type ?? null, type ?? null);
  return row ? getTicket(store, row.id) : null;
}

// Selects and claims in one transaction, so concurrent agents never get the same ticket.
export function claimNext(
  store: Store,
  appKey: string,
  type: TicketType | undefined,
  caller: Caller,
  live: LiveMap,
): Ticket | null {
  return writeTx(store, () => {
    const ticket = findNext(store, appKey, type);
    return ticket ? claimTicket(store, ticket.id, caller, live) : null;
  });
}

function takeOver(store: Store, ticket: Ticket, caller: Caller, live: LiveMap, force: boolean, at: string): void {
  const holder = claimedSession(store, ticket.id);
  if (holder !== null && holder === callerSessionId(caller)) return;
  const described = holder === null ? null : describeHolder(store, ticket.id, holder, live);
  if (holder !== null && live.has(holder) && !force) {
    throw new DocketError(
      'conflict',
      `${ticket.id} is held by the running session ${described}: ` +
        'take another ticket; --force only if the user asked you to take this one over',
    );
  }
  const title = described === null ? 'Claimed' : `Claimed, taking over from ${described}`;
  insertEvent(store, ticket.id, { kind: 'system', title }, caller, at);
}

// The session the ticket is in doing for, null when it is in no other status.
export function claimedSession(store: Store, ticketId: string): string | null {
  return (
    store.db
      .query<{ claimed_session: string | null }, [string]>('SELECT claimed_session FROM tickets WHERE id = ?')
      .get(ticketId)?.claimed_session ?? null
  );
}

// `"name" (session id)`, or the bare id when the session has no name.
function describeHolder(store: Store, ticketId: string, sessionId: string, live: LiveMap): string {
  const session = ticketSessions(store, ticketId, live).find((candidate) => candidate.sessionId === sessionId);
  const name = session?.live?.name ?? session?.name;
  return name ? `"${name}" (${sessionId})` : sessionId;
}
