import { rmSync } from 'node:fs';
import { artifactPath, artifactsByEvent } from './artifacts';
import { USER } from './context';
import { nowIso, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { insertEvent } from './events';
import type { LiveMap } from './live';
import { ticketSession } from './sessions';
import { changeStatus, getTicket } from './tickets';
import type { Ticket } from './types';

// Forgets a session that does not run anymore, often one launched by mistake: the ticket goes back to how it was
// before it, with no trace of the session but the owner's own lines. The entries it wrote go with their files,
// the claim and the branch it gave the ticket too. Its worktree stays on disk, with whatever work it holds.
// A session Stripbay launched leaves Claude Code's background list by itself once no ticket knows it (launched.ts).
export function deleteAgent(store: Store, ref: string, sessionId: string, live: LiveMap): Ticket {
  const ticket = getTicket(store, ref);
  const session = ticketSession(store, ticket.id, sessionId, live);
  const name = session.name ?? sessionId;
  if (session.live) throw new StripbayError('conflict', `The session "${name}" is still running: stop it first`);
  const files = writeTx(store, () => {
    const at = nowIso();
    const files = deleteEntries(store, ticket.id, sessionId);
    if (session.claimed) changeStatus(store, getTicket(store, ticket.id), 'todo', USER, at);
    store.db.query('DELETE FROM sessions WHERE ticket_id = ? AND session_id = ?').run(ticket.id, sessionId);
    dropBranch(store, ticket.id);
    insertEvent(store, ticket.id, { kind: 'system', title: `Agent deleted: ${name}` }, USER, at);
    return files;
  });
  for (const file of files) rmSync(file, { force: true });
  return getTicket(store, ticket.id);
}

// Deletes the entries the session wrote on the ticket, their artifacts with them. Returns the files those
// artifacts kept, to remove once the deletion is committed.
function deleteEntries(store: Store, ticketId: string, sessionId: string): string[] {
  const eventIds = store.db
    .query<{ id: number }, [string, string]>('SELECT id FROM events WHERE ticket_id = ? AND session_id = ?')
    .all(ticketId, sessionId)
    .map((row) => row.id);
  const artifacts = [...artifactsByEvent(store, eventIds).values()].flat();
  store.db.query('DELETE FROM events WHERE id IN (SELECT value FROM json_each(?))').run(JSON.stringify(eventIds));
  return artifacts.flatMap((artifact) => artifactPath(store.home, artifact) ?? []);
}

// The ticket keeps a branch another of its sessions works on.
function dropBranch(store: Store, ticketId: string): void {
  store.db
    .query(
      `UPDATE tickets SET branch = NULL WHERE id = ?1
       AND NOT EXISTS (SELECT 1 FROM sessions WHERE ticket_id = ?1 AND branch = tickets.branch)`,
    )
    .run(ticketId);
}
