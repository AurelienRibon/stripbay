import { getApp } from './apps';
import { moveTicketArtifacts } from './artifacts';
import type { Caller } from './context';
import { nowIso, referencesTo, writeTx, type Store } from './db';
import { DocketError } from './errors';
import { insertEvent } from './events';
import type { LiveMap } from './live';
import { isMovable } from './move-rules';
import { ticketPrs } from './prs';
import { ticketSessions } from './sessions';
import { tagChangeTitle } from './tag-rules';
import { allocateSeq, getTicket } from './tickets';
import type { App, Ticket } from './types';

// Moves a ticket created in the wrong app to the right one, as its next ticket there: DOCK-111 becomes STORM-46,
// with its timeline and files. The former id finds nothing anymore, and no ticket gets it again. The tags the
// app does not have are dropped.
export function moveTicket(store: Store, ref: string, appRef: string, caller: Caller): Ticket {
  const { from, moved } = writeTx(store, () => {
    const at = nowIso();
    const ticket = getTicket(store, ref);
    const app = getApp(store, appRef);
    checkMovable(store, ticket, app);
    const id = renameTicket(store, ticket.id, app);
    const title = `Moved from ${ticket.id} (${getApp(store, ticket.app).name})`;
    insertEvent(store, id, { kind: 'system', title }, caller, at);
    keepAppTags(store, id, ticket.tags, app, caller, at);
    return { from: ticket.id, moved: getTicket(store, id) };
  });
  moveTicketArtifacts(store.home, from, moved.id);
  return moved;
}

function checkMovable(store: Store, ticket: Ticket, app: App): void {
  if (app.key === ticket.app) throw new DocketError('invalid', `${ticket.id} is already in ${app.name}`);
  const work = { sessions: ticketSessions(store, ticket.id, NO_LIVE), prs: ticketPrs(store, ticket.id) };
  if (isMovable(work)) return;
  throw new DocketError('conflict', `An agent worked on ${ticket.id}: only a ticket nobody worked on moves`);
}

// Gives the ticket the next id of the app in every row that holds it. Foreign keys are checked at commit, once
// every row agrees again. Returns the new id.
function renameTicket(store: Store, id: string, app: App): string {
  const seq = allocateSeq(store, app.key);
  const next = `${app.prefix}-${seq}`;
  store.db.run('PRAGMA defer_foreign_keys = ON');
  for (const ref of referencesTo(store, 'tickets')) {
    store.db.query(`UPDATE ${ref.table} SET ${ref.column} = ? WHERE ${ref.column} = ?`).run(next, id);
  }
  store.db.query('UPDATE tickets SET id = ?, app = ?, seq = ? WHERE id = ?').run(next, app.key, seq, id);
  return next;
}

function keepAppTags(store: Store, id: string, tags: string[], app: App, caller: Caller, at: string): void {
  const kept = tags.filter((tag) => app.tags.some((allowed) => allowed.name === tag));
  if (kept.length === tags.length) return;
  store.db.query('UPDATE tickets SET tags = ? WHERE id = ?').run(JSON.stringify(kept), id);
  insertEvent(store, id, { kind: 'system', title: tagChangeTitle(tags, kept), body: NOT_IN_APP }, caller, at);
}

const NO_LIVE: LiveMap = new Map();
const NOT_IN_APP = 'Not among the tags of the app it moved to';
