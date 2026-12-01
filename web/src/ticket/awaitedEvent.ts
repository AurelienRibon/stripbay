import type { TicketDetail, TicketEvent } from '../../../src/core/types';

// What the ticket waits for the owner on: the agent's latest question on a blocked ticket, its latest summary on
// one in review. It reads twice, in the banner at the top and in the timeline, each time with the box to answer
// or review it: the comment box at the end of the timeline gives way meanwhile.
export function awaitedEvent(ticket: Pick<TicketDetail, 'status' | 'events'>): TicketEvent | null {
  const kind = AWAITED_KIND[ticket.status];
  return kind ? (ticket.events.findLast((event) => event.kind === kind) ?? null) : null;
}

const AWAITED_KIND: Partial<Record<TicketDetail['status'], TicketEvent['kind']>> = {
  blocked: 'question',
  review: 'summary',
};
