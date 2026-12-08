import { callerSessionId, type Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { insertEvent } from './events';
import { endListening, listeningSession } from './listeners';
import type { LiveMap } from './live';
import { hasWorkedOn, recordAgent, ticketSessions } from './sessions';
import { changeStatus, getTicket, priorityRankSql } from './tickets';
import type { Ticket, TicketStatus, TicketType } from './types';

// Where a ticket is work to take: still to do, or in progress.
const CLAIMABLE: ReadonlySet<TicketStatus> = new Set(['todo', 'doing']);

// Puts the ticket in `doing` for the caller. A ticket belongs to the running session that claimed it while it
// is in `doing`, or that listens on it: taking it from that session requires `force`, and ends its listening.
export function claimTicket(store: Store, ref: string, caller: Caller, live: LiveMap, force = false): Ticket {
  return writeTx(store, () => {
    const ticket = getTicket(store, ref);
    const at = nowIso();
    const me = callerSessionId(caller);
    const holder = holderOf(store, ticket, live);
    const mine = holder !== null && holder.sessionId === me;
    const described = holder === null ? null : describeHolder(store, ticket.id, holder.sessionId, live);
    if (holder?.running && !mine && !force) {
      throw new StripbayError(
        'conflict',
        `${ticket.id} is held by the running session ${described}: ` +
          'take another ticket; --force only if the user asked you to take this one over',
      );
    }
    if (ticket.status !== 'doing') changeStatus(store, ticket, 'doing', caller, at);
    else if (!mine) {
      const title = described === null ? 'Claimed' : `Claimed, taking over from ${described}`;
      insertEvent(store, ticket.id, { kind: 'system', title }, caller, at);
    }
    store.db.query('UPDATE tickets SET claimed_session = ? WHERE id = ?').run(me, ticket.id);
    endListening(store, ticket.id, me);
    recordAgent(store, ticket.id, caller, at);
    return getTicket(store, ticket.id);
  });
}

// What `stripbay claim` does with a ticket. A session that already worked on it and finds it waiting for the
// owner, or closed, leaves it as it is and only listens on it. Any other ticket is claimed. Either way, taking
// it from the running session that holds it requires `force`.
// Returns whether the ticket is new to the caller.
export function joinTicket(store: Store, ref: string, caller: Caller, live: LiveMap, force = false): boolean {
  const ticket = getTicket(store, ref);
  const known = caller.author === 'agent' && hasWorkedOn(store, ticket.id, caller.sessionId);
  if (!known || CLAIMABLE.has(ticket.status)) claimTicket(store, ticket.id, caller, live, force);
  else if (force) takeOverListening(store, ticket, caller, live);
  else checkNotHeld(store, ticket.id, caller, live);
  return !known;
}

// Refuses an agent's journal entry or status change on a ticket that another running session holds:
// that session owns the work. The user is never refused, and `stripbay claim --force` takes the ticket over.
export function checkNotHeld(store: Store, ref: string, caller: Caller, live: LiveMap): void {
  if (caller.author !== 'agent') return;
  const ticket = getTicket(store, ref);
  const holder = holderOf(store, ticket, live);
  if (!holder?.running || holder.sessionId === caller.sessionId) return;
  throw new StripbayError(
    'conflict',
    `${ticket.id} is held by the running session ${describeHolder(store, ticket.id, holder.sessionId, live)}: ` +
      'leave it a note with stripbay comment; stripbay claim --force only if the user asked you to take it over',
  );
}

// The running session that holds the ticket, described for a message; null when none does.
export function runningHolder(store: Store, ticket: Ticket, live: LiveMap): string | null {
  const holder = holderOf(store, ticket, live);
  return holder?.running ? describeHolder(store, ticket.id, holder.sessionId, live) : null;
}

// The first todo ticket of the app, by priority then seq. A scheduled one is not ready: it starts at its time.
export function findNext(store: Store, appKey: string, type?: TicketType): Ticket | null {
  const row = store.db
    .query<{ id: string }, [string, string | null, string | null]>(
      `SELECT id FROM tickets WHERE app = ? AND status = 'todo' AND start_at IS NULL AND (? IS NULL OR type = ?)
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

interface Holder {
  sessionId: string;
  running: boolean;
}

// The session that claimed the ticket while it is in doing, running or not, else one listening on it.
function holderOf(store: Store, ticket: Ticket, live: LiveMap): Holder | null {
  const claimed = ticket.status === 'doing' ? claimedSession(store, ticket.id) : null;
  if (claimed !== null && live.has(claimed)) return { sessionId: claimed, running: true };
  const listening = listeningSession(store, ticket.id);
  if (listening !== null) return { sessionId: listening, running: true };
  return claimed === null ? null : { sessionId: claimed, running: false };
}

// The session the ticket is in doing for, null when it is in no other status.
export function claimedSession(store: Store, ticketId: string): string | null {
  return (
    store.db
      .query<{ claimed_session: string | null }, [string]>('SELECT claimed_session FROM tickets WHERE id = ?')
      .get(ticketId)?.claimed_session ?? null
  );
}

// A ticket that waits for the owner, or is closed, taken from the session listening on it: that session stops
// listening, and the caller holds the ticket through its own claim.
function takeOverListening(store: Store, ticket: Ticket, caller: Caller, live: LiveMap): void {
  writeTx(store, () => {
    const me = callerSessionId(caller);
    const holder = holderOf(store, ticket, live);
    if (holder?.running && holder.sessionId !== me) {
      const title = `Taken over from ${describeHolder(store, ticket.id, holder.sessionId, live)}`;
      insertEvent(store, ticket.id, { kind: 'system', title }, caller, nowIso());
    }
    endListening(store, ticket.id, me);
  });
}

// `"name" (session id)`, or the bare id when the session has no name.
function describeHolder(store: Store, ticketId: string, sessionId: string, live: LiveMap): string {
  const session = ticketSessions(store, ticketId, live).find((candidate) => candidate.sessionId === sessionId);
  const name = session?.live?.name ?? session?.name;
  return name ? `"${name}" (${sessionId})` : sessionId;
}
