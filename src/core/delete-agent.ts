import { USER } from './context';
import { nowIso, writeTx, type Store } from './db';
import { deletedTitle, leavesToDo } from './delete-agent-rules';
import { StripbayError } from './errors';
import { insertEvent } from './events';
import type { LiveMap } from './live';
import { endAgentRequests } from './requests';
import { ticketSession } from './sessions';
import { changeStatus, getTicket, getTicketDetail } from './tickets';
import type { Ticket } from './types';

// Takes a session that does not run anymore off its ticket, for another agent to take over. Its work stays: what it
// wrote in the timeline with the files, the branch, and its worktree on disk. Starting the ticket over is a reset
// (reset.ts). The requests it left open end with it: nobody waits for them.
// A session Stripbay launched leaves Claude Code's background list by itself once no ticket knows it (launched.ts).
export function deleteAgent(store: Store, ref: string, sessionId: string, live: LiveMap): Ticket {
  const ticket = getTicketDetail(store, ref, live);
  const session = ticketSession(store, ticket.id, sessionId, live);
  const name = session.name ?? sessionId;
  if (session.live) throw new StripbayError('conflict', `The session "${name}" is still running: stop it first`);
  return writeTx(store, () => {
    const at = nowIso();
    endAgentRequests(store, ticket.id, sessionId, at);
    if (leavesToDo(ticket, sessionId)) changeStatus(store, ticket, 'todo', USER, at);
    store.db.query('DELETE FROM sessions WHERE ticket_id = ? AND session_id = ?').run(ticket.id, sessionId);
    insertEvent(store, ticket.id, { kind: 'system', title: deletedTitle(name), sessionId }, USER, at);
    return getTicket(store, ticket.id);
  });
}
