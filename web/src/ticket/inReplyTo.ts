import { parsePrTitle } from '../../../src/core/pr-rules';
import type { EventKind, PrEventKind, TicketDetail, TicketEvent } from '../../../src/core/types';

// What the agent answers when it turns to the owner (a summary, a question, a request), for the owner who lost the
// thread: what was asked of the agent since it last handed the ticket over to him with a summary or a question
// (since its creation for the first time). His own words, those of an agent of another ticket, and what Stripbay read
// on its pull requests that calls for work. Empty when the agent worked on its own: nothing to recall.
// A request is no handover: the agent goes on with the rest, and what it was asked before still stands.
export function inReplyTo(ticket: Pick<TicketDetail, 'events' | 'sessions'>, handover: TicketEvent): TicketEvent[] {
  const end = ticket.events.findIndex((event) => event.id === handover.id);
  const start = ticket.events.findLastIndex((event, index) => index < end && HANDOVERS.has(event.kind));
  const own = new Set(ticket.sessions.map((session) => session.sessionId));
  return ticket.events.slice(start + 1, end).filter((event) => asksForWork(event, own));
}

const HANDOVERS = new Set<EventKind>(['summary', 'question']);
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
