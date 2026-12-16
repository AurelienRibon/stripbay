import { claimedSession, claimTicket } from './claim';
import type { AgentCaller } from './context';
import type { Store } from './db';
import { listEvents } from './events';
import type { LiveMap } from './live';
import { parsePrTitle, splitNewsBody } from './pr-rules';
import { hasPendingMerge } from './prs';
import { endedRequest } from './request-rules';
import { markSeen, seenEventId } from './sessions';
import { parseStatusChange } from './status-rules';
import { getTicket } from './tickets';
import type { OwnerAction, OwnerActionKind, StatusChange, TicketEvent, TicketStatus } from './types';

// One look at the tickets a session listens on.
export interface OwnerCheck {
  actions: OwnerAction[]; // ticket by ticket, in the given order, oldest first
  open: string[]; // given tickets that are not done or dropped, or approved with a pull request still to merge
  since: number; // cursor for the next look: the owner's events up to this id are reported
  // The UI writes Continue and Answer as a comment, then the status change. A comment that ends the
  // timeline of a ticket still in review or blocked may be the first half: look again shortly.
  unsettled: boolean;
}

const CLOSED: ReadonlySet<TicketStatus> = new Set(['done', 'dropped']);
const AWAITING_OWNER: ReadonlySet<TicketStatus> = new Set(['review', 'blocked']);
// Words with a move to doing from there hand the work back to its agent: a send back.
const REOPENED_FROM: ReadonlySet<TicketStatus> = new Set(['review', 'done']);
const WORDS: ReadonlySet<OwnerActionKind> = new Set(['sent back', 'answered', 'comment']);

// What the owner did on the tickets after the cursor, and what Stripbay journaled of their pull requests.
// Without a cursor, each ticket starts after what `watcher` (a session) was last told. One never told
// anything starts after the last agent event of the ticket: what the owner wrote since is reported.
// Every read shares one snapshot, so the returned cursor covers exactly what was seen.
export function checkOwnerActions(
  store: Store,
  ticketIds: string[],
  since: number | null,
  watcher: string | null = null,
): OwnerCheck {
  return store.db.transaction(() => {
    const tickets = ticketIds.map((id) => {
      const ticket = getTicket(store, id);
      return { ticket, events: listEvents(store, ticket.id, since ?? startOf(store, ticket.id, watcher)) };
    });
    const actions = tickets.flatMap(({ ticket, events }) =>
      withoutSilentApprovals(groupActions(ticket.id, events), hasPendingMerge(store, ticket.id)),
    );
    // An approved ticket is still watched while Stripbay has a pull request of it to merge.
    const open = tickets.filter(({ ticket }) => !CLOSED.has(ticket.status) || hasPendingMerge(store, ticket.id));
    return {
      actions,
      open: open.map(({ ticket }) => ticket.id),
      since: Math.max(since ?? 0, lastEventId(store)),
      unsettled: tickets.some(({ ticket, events }) => {
        const last = events.at(-1);
        return last !== undefined && isOwnerWords(last) && AWAITING_OWNER.has(ticket.status);
      }),
    };
  })();
}

// A session never told anything on a ticket reads the owner's actions from its last agent event, a point each of
// its entries moves, past words its claim holds for the end of its turn or has not told it yet. A session that
// listens keeps that point as what it was told.
export function keepStart(store: Store, ticketIds: string[], sessionId: string): void {
  for (const id of ticketIds) {
    if (!seenEventId(store, id, sessionId)) markSeen(store, [id], sessionId, lastAgentEventId(store, id));
  }
}

// The owner's words on a ticket that is not closed are work for the session listening on it: the ticket goes
// to doing for that session at once, so the owner sees them taken, and a ticket in review is not approved
// while it changes. So are his words with an approval he sent to doing himself, for nobody yet. Returns the
// tickets taken.
export function takeBack(store: Store, actions: OwnerAction[], listener: AgentCaller, live: LiveMap): string[] {
  const worded = new Set(actions.filter(isWorkForAgent).map((action) => action.ticketId));
  const taken = [...worded].filter((id) => {
    const { status } = getTicket(store, id);
    if (status === 'doing') return claimedSession(store, id) === null;
    return !CLOSED.has(status);
  });
  for (const id of taken) claimTicket(store, id, listener, live);
  return taken;
}

function isWorkForAgent(action: OwnerAction): boolean {
  return WORDS.has(action.kind) || isFollowUp(action);
}

// The owner approved the work and sent the ticket back to its agent, to follow up on what he wrote.
export function isFollowUp(action: OwnerAction): boolean {
  return action.kind === 'approved' && action.change?.to === 'doing';
}

// The owner's events as actions. A comment directly followed by a status change is one action with it, and so is
// the comment he answered a request with, and its end.
function groupActions(ticketId: string, events: TicketEvent[]): OwnerAction[] {
  return events.flatMap((event, index): OwnerAction[] => {
    const journaled = stripbayAction(ticketId, event);
    if (journaled) return [journaled];
    const previous = events[index - 1];
    const comment = previous !== undefined && isOwnerWords(previous) ? previous : null;
    const change = ownerStatusChange(event);
    if (change) return [ownerAction(ticketId, change, comment, event.body.trim())];
    const ended = ownerEnded(event);
    if (ended) {
      const answer = comment && isAnswer(comment, event) ? comment : null;
      return [{ ticketId, kind: ended.ending, change: null, comment: answer, note: ended.title, journaled: null }];
    }
    if (event.kind === 'request' && event.denied) return [requested(ticketId, event)];
    const next = events[index + 1];
    const pairedWithNext = next !== undefined && (ownerStatusChange(next) !== null || isAnswer(event, next));
    return isOwnerWords(event) && !pairedWithNext ? [ownerAction(ticketId, null, event, '')] : [];
  });
}

// An approval with nothing said is no news while Stripbay has a pull request of the ticket to merge: the
// merge, or why it is blocked, says it. One action then tells the agent both.
function withoutSilentApprovals(actions: OwnerAction[], pendingMerge: boolean): OwnerAction[] {
  return actions.filter((action, index) => {
    if (action.kind !== 'approved' || action.comment || action.note) return true;
    return !pendingMerge && !actions.slice(index + 1).some(isMergeOutcome);
  });
}

function isMergeOutcome(action: OwnerAction): boolean {
  return action.kind === 'merged' || action.kind === 'merge blocked';
}

function ownerAction(
  ticketId: string,
  change: StatusChange | null,
  comment: TicketEvent | null,
  note: string,
): OwnerAction {
  const kind = actionKind(change, comment !== null || note !== '');
  return { ticketId, kind, change, comment, note, journaled: null };
}

// Stripbay journals what becomes of a pull request (merged or not, a red CI, a conflict, a review) as system
// events of its own (pr-sync.ts).
function stripbayAction(ticketId: string, event: TicketEvent): OwnerAction | null {
  const kind = event.author === 'stripbay' && event.kind === 'system' ? parsePrTitle(event.title) : null;
  if (!kind) return null;
  const { url } = splitNewsBody(event.body);
  const note = url ? `${event.title} (${url})` : event.title;
  return { ticketId, kind, change: null, comment: null, note, journaled: event };
}

// What a change of status by the owner is, with or without words of his: null tells his words alone.
export function actionKind(change: StatusChange | null, withWords: boolean): OwnerActionKind {
  if (!change) return 'comment';
  if (change.to === 'dropped') return 'dropped';
  if (change.approved || (change.from === 'review' && change.to === 'done')) return 'approved';
  if (change.from === 'review' && change.to === 'todo') return 'sent back';
  if (REOPENED_FROM.has(change.from) && change.to === 'doing' && withWords) return 'sent back';
  if (change.from === 'blocked' && change.to === 'todo' && withWords) return 'answered';
  return 'status';
}

// changeStatus (tickets.ts) journals a status change as a system event (status-rules.ts).
function ownerStatusChange(event: TicketEvent): StatusChange | null {
  return event.author === 'user' && event.kind === 'system' ? parseStatusChange(event.title) : null;
}

// The request the owner ended with this event, and how. Null for any other event: an agent that ends its own
// request has nothing to be told.
function ownerEnded(event: TicketEvent): ReturnType<typeof endedRequest> {
  return event.author === 'user' ? endedRequest(event) : null;
}

// The owner's words are his answer to the request `end` ended when written with that end, at the same time
// (handleAsOwner, server/tickets.ts). Words written before, even just before, are words of their own: a verdict on a
// call auto mode refused may go without any.
function isAnswer(words: TicketEvent, end: TicketEvent): boolean {
  return ownerEnded(end) !== null && words.createdAt === end.createdAt;
}

// The request Stripbay made for the agent, of a call auto mode refused it: the agent learns the owner is asked.
function requested(ticketId: string, request: TicketEvent): OwnerAction {
  return { ticketId, kind: 'requested', change: null, comment: null, note: request.title, journaled: null };
}

// Comments, and any journal entry the owner wrote himself. System events other than status changes
// (created, claimed) are not actions, nor is a side question: a copy of the session answers it, the session is told
// nothing (asides.ts).
function isOwnerWords(event: TicketEvent): boolean {
  return event.author === 'user' && event.kind !== 'system' && event.kind !== 'aside';
}

function startOf(store: Store, ticketId: string, watcher: string | null): number {
  const told = watcher === null ? 0 : seenEventId(store, ticketId, watcher);
  return told || lastAgentEventId(store, ticketId);
}

function lastAgentEventId(store: Store, ticketId: string): number {
  return (
    store.db
      .query<{ id: number | null }, [string]>(
        `SELECT max(id) AS id FROM events WHERE ticket_id = ? AND author = 'agent'`,
      )
      .get(ticketId)?.id ?? 0
  );
}

function lastEventId(store: Store): number {
  return store.db.query<{ id: number | null }, []>('SELECT max(id) AS id FROM events').get()?.id ?? 0;
}
