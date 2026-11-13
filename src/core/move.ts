import { getApp } from './apps';
import { moveTicketArtifacts } from './artifacts';
import type { Caller } from './context';
import { nowIso, referencesTo, writeTx, type Store } from './db';
import { DocketError } from './errors';
import { insertEvent } from './events';
import { listeningSession } from './listeners';
import { allocateSeq, getTicket } from './tickets';
import type { App, Ticket } from './types';

export interface TicketMove {
  from: string; // the ticket's id before the move
  to: string;
}

// Moves tickets to another app, in the order given: each takes the next id there (STOIC-12 becomes HEALTH-3) in
// every row that holds it, and its former ids keep finding it (getTicket).
export function moveTickets(store: Store, appRef: string, refs: string[], caller: Caller): TicketMove[] {
  const moves = writeTx(store, () => {
    const app = getApp(store, appRef);
    const byId = new Map(refs.map((ref) => getTicket(store, ref)).map((ticket) => [ticket.id, ticket]));
    const tickets = [...byId.values()];
    for (const ticket of tickets) checkMovable(store, ticket, app);
    store.db.run('PRAGMA defer_foreign_keys = ON'); // the rows holding the id agree again by the commit
    const at = nowIso();
    return tickets.map((ticket) => moveTicket(store, ticket, app, caller, at));
  });
  for (const move of moves) moveTicketArtifacts(store.home, move.from, move.to);
  return moves;
}

function moveTicket(store: Store, ticket: Ticket, app: App, caller: Caller, at: string): TicketMove {
  const seq = allocateSeq(store, app.key);
  const id = `${app.prefix}-${seq}`;
  store.db.query('UPDATE tickets SET id = ?, app = ?, seq = ? WHERE id = ?').run(id, app.key, seq, ticket.id);
  for (const ref of referencesTo(store, 'tickets')) {
    store.db.query(`UPDATE ${ref.table} SET ${ref.column} = ? WHERE ${ref.column} = ?`).run(id, ticket.id);
  }
  keepFormerIds(store, ticket, id);
  const title = `Moved from ${getApp(store, ticket.app).name} (${ticket.id})`;
  insertEvent(store, id, { kind: 'system', title }, caller, at);
  return { from: ticket.id, to: id };
}

// A `docket claim` knows its tickets by id: one listening on a ticket that moves would lose it.
function checkMovable(store: Store, ticket: Ticket, app: App): void {
  if (ticket.app === app.key) throw new DocketError('invalid', `${ticket.id} is already in ${app.name}`);
  if (listeningSession(store, ticket.id)) {
    throw new DocketError('conflict', `An agent listens on ${ticket.id}: move it once it stops`);
  }
}

// The id the ticket leaves, and the ones the former prefixes of its app gave it, keep finding it. One that another
// ticket left before goes to this one, which carried it last.
function keepFormerIds(store: Store, ticket: Ticket, id: string): void {
  store.db
    .query(
      `INSERT OR REPLACE INTO former_ids (id, ticket_id)
       SELECT ?1, ?2 UNION ALL SELECT prefix || '-' || ?3, ?2 FROM former_prefixes WHERE app = ?4`,
    )
    .run(ticket.id, id, ticket.seq, ticket.app);
}
