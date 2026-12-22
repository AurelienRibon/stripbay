import { deletedAgents } from '../../../src/core/delete-agent-rules';
import { parsePrTitle } from '../../../src/core/pr-rules';
import type { EventKind, PrEventKind, TicketDetail, TicketEvent } from '../../../src/core/types';

type Round = Pick<TicketDetail, 'events' | 'sessions'>;

// What the agent answers when it turns to the owner (a summary, a question, a request), for the owner who lost the
// thread: what was asked of the agent since it last handed the ticket over to him with a summary or a question
// (since its creation for the first time). His own words, those of an agent of another ticket, and what Stripbay read
// on its pull requests that calls for work. Empty when the agent worked on its own: nothing to recall.
// A request is no handover: the agent goes on with the rest, and what it was asked before still stands.
// Without a `handover`, what it was asked in the round it still has in hand.
export function inReplyTo(ticket: Round, handover: TicketEvent | null): TicketEvent[] {
  const own = ownSessions(ticket);
  return roundBefore(ticket.events, handover).filter((event) => asksForWork(event, own));
}

// What the agent of the ticket journaled of the round it still has in hand, oldest first: its steps, and what it
// wrote to the owner. A request is told by its own banner while it calls for him.
export function journaledSince(ticket: Round): TicketEvent[] {
  const own = ownSessions(ticket);
  return roundBefore(ticket.events, null).filter(
    (event) => event.author === 'agent' && JOURNALED.has(event.kind) && !fromPeer(event, own),
  );
}

export function isHandover(event: TicketEvent): boolean {
  return HANDOVERS.has(event.kind);
}

// The events since the handover before `handover`, up to it: up to now without one.
function roundBefore(events: TicketEvent[], handover: TicketEvent | null): TicketEvent[] {
  const end = handover ? events.findIndex((event) => event.id === handover.id) : events.length;
  const start = events.findLastIndex((event, index) => index < end && isHandover(event));
  return events.slice(start + 1, end);
}

// The agents deleted since are no peers: they worked on the ticket.
function ownSessions({ events, sessions }: Round): Set<string> {
  return new Set([...sessions.map((session) => session.sessionId), ...deletedAgents(events).keys()]);
}

const HANDOVERS = new Set<EventKind>(['summary', 'question']);
const JOURNALED = new Set<EventKind>(['progress', 'problem', 'solution', 'decision', 'comment']);
// A pull request merged or closed asks nothing more of the agent.
const PR_NEWS_FOR_WORK = new Set<PrEventKind>(['conflict', 'ci failed', 'feedback', 'merge blocked']);

function asksForWork(event: TicketEvent, own: Set<string>): boolean {
  if (event.kind === 'comment') return event.author === 'user' || fromPeer(event, own);
  const news = event.kind === 'system' && event.author === 'stripbay' ? parsePrTitle(event.title) : null;
  return news !== null && PR_NEWS_FOR_WORK.has(news);
}

// The agent's own comments (a correction of its summary) ask nothing: a peer writes from a session of its own.
function fromPeer(event: TicketEvent, own: Set<string>): boolean {
  return event.author === 'agent' && event.sessionId !== null && !own.has(event.sessionId);
}
