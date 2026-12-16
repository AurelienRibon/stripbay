import { rmSync } from 'node:fs';
import { USER } from './context';
import { nowIso, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { deleteEvents, insertEvent } from './events';
import type { LiveMap } from './live';
import { dropOrphanPrs } from './prs';
import { RESET, whyNotResettable } from './reset-rules';
import { getTicketDetail } from './tickets';
import type { TicketDetail, TicketStatus } from './types';

// Starts a ticket over, as if the owner had just written it: a description or an app he got wrong, seen once its
// agent was at work. Its timeline goes but for its creation (the screenshots he gave with it stay), with the files
// of its entries, and so do its agents and their conversations, its claim, branch, schedule and the pull requests
// it had, all closed. Its title, description, type, priority and tags stay as they are now. It goes back to todo,
// an idea in the backlog stays there, and nothing keeps it from moving to another app anymore. One line tells of
// the reset, with `removed`: what went of its work on disk (server/reset.ts, which stops its agents first).
export function resetTicket(store: Store, ref: string, live: LiveMap, removed: string[] = []): TicketDetail {
  const ticket = getTicketDetail(store, ref, live);
  checkResettable(ticket);
  checkStopped(ticket);
  const files = writeTx(store, () => {
    const at = nowIso();
    const files = deleteEvents(store, laterEvents(store, ticket.id));
    forgetWork(store, ticket.id);
    startOver(store, ticket.id, restartStatus(ticket.status));
    insertEvent(store, ticket.id, { kind: 'system', title: RESET, body: removedLine(removed) }, USER, at);
    return files;
  });
  for (const file of files) rmSync(file, { recursive: true, force: true });
  return getTicketDetail(store, ticket.id, live);
}

export function checkResettable(ticket: TicketDetail): void {
  const why = whyNotResettable(ticket);
  if (why) throw new StripbayError('conflict', `${ticket.id} cannot be reset. ${why}`);
}

// Its agents in the background are stopped first: they would go on working on a ticket that forgot them.
function checkStopped(ticket: TicketDetail): void {
  const running = ticket.sessions.find((session) => session.live);
  if (!running) return;
  const name = running.live?.name ?? running.name ?? running.sessionId;
  throw new StripbayError('conflict', `The session "${name}" is still running: stop it first`);
}

// Every event but the first, its creation.
function laterEvents(store: Store, ticketId: string): number[] {
  return store.db
    .query<{ id: number }, [string]>(
      'SELECT id FROM events WHERE ticket_id = ?1 AND id > (SELECT min(id) FROM events WHERE ticket_id = ?1)',
    )
    .all(ticketId)
    .map((row) => row.id);
}

// Its sessions, pull requests, branch merged on this machine and the conclusion of an earlier close: a pull request
// no other ticket has goes too.
function forgetWork(store: Store, ticketId: string): void {
  for (const table of ['sessions', 'ticket_prs', 'local_merges', 'conclusions']) {
    store.db.query(`DELETE FROM ${table} WHERE ticket_id = ?`).run(ticketId);
  }
  dropOrphanPrs(store);
}

// The slug goes with the branch: the next agent's is named after the ticket as it reads now.
function startOver(store: Store, ticketId: string, status: TicketStatus): void {
  store.db
    .query(
      `UPDATE tickets SET status = ?, closed_at = NULL, claimed_session = NULL, waiting = NULL, waiting_since = NULL,
         branch = NULL, slug = NULL, pending_agent = NULL, start_at = NULL
       WHERE id = ?`,
    )
    .run(status, ticketId);
}

function restartStatus(status: TicketStatus): TicketStatus {
  return status === 'backlog' ? 'backlog' : 'todo';
}

function removedLine(removed: string[]): string {
  return removed.length ? `Removed ${removed.join(', ')}.` : '';
}
