import { callerSessionId, type Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { DocketError } from './errors';
import { insertEvent } from './events';
import type { LiveMap } from './live';
import { recordAgent, ticketSessions } from './sessions';
import { changeStatus, getTicket, priorityRankSql } from './tickets';
import type { Ticket, TicketSession, TicketType } from './types';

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
  const session = ticketSessions(store, ticket.id, live).find((candidate) => candidate.sessionId === holder);
  if (holder !== null && live.has(holder) && !force) {
    throw new DocketError(
      'conflict',
      `${ticket.id} is being worked on by the running session ${describe(holder, session)}, use --force to take it over`,
    );
  }
  const title = holder === null ? 'Claimed' : `Claimed, taking over from ${describe(holder, session)}`;
  insertEvent(store, ticket.id, { kind: 'system', title }, caller, at);
}

function claimedSession(store: Store, ticketId: string): string | null {
  return (
    store.db
      .query<{ claimed_session: string | null }, [string]>('SELECT claimed_session FROM tickets WHERE id = ?')
      .get(ticketId)?.claimed_session ?? null
  );
}

function describe(sessionId: string, session: TicketSession | undefined): string {
  const name = session?.live?.name ?? session?.name;
  return name ? `"${name}" (${sessionId})` : sessionId;
}
