import type { TicketSummary } from '../../../src/core/types';
import { CLOSED } from '../lib/meta';

// What an app closed, day by day over the last four weeks, as the column beside its list draws it.

export const HISTORY_DAYS = 28;
const WEEK = 7;

export type ClosedTicket = TicketSummary & { closedAt: string };

export interface ClosingDay {
  start: number; // its local midnight, in ms
  done: ClosedTicket[];
  dropped: ClosedTicket[];
}

// The tickets closed (done or dropped) on each of the last HISTORY_DAYS days, the oldest first, today last.
export function closingDays(tickets: TicketSummary[], at: number): ClosingDay[] {
  const today = new Date(at);
  const days = Array.from({ length: HISTORY_DAYS }, (_, index): ClosingDay => ({
    start: new Date(today.getFullYear(), today.getMonth(), today.getDate() - (HISTORY_DAYS - 1 - index)).getTime(),
    done: [],
    dropped: [],
  }));
  const byStart = new Map(days.map((day) => [day.start, day]));
  for (const ticket of tickets.filter(isClosed)) {
    const day = byStart.get(midnight(ticket.closedAt));
    if (day) day[ticket.status === 'done' ? 'done' : 'dropped'].push(ticket);
  }
  return days;
}

// Closed in the last seven days, and in the seven before.
export function weekCounts(days: ClosingDay[]): { current: number; previous: number } {
  const count = (week: ClosingDay[]) => week.reduce((sum, day) => sum + closedOn(day), 0);
  return { current: count(days.slice(-WEEK)), previous: count(days.slice(-2 * WEEK, -WEEK)) };
}

export function closedOn(day: ClosingDay): number {
  return day.done.length + day.dropped.length;
}

// The tickets closed last, the latest first.
export function latestClosed(tickets: TicketSummary[], count: number): ClosedTicket[] {
  return tickets
    .filter(isClosed)
    .sort((a, b) => b.closedAt.localeCompare(a.closedAt))
    .slice(0, count);
}

export function isClosed(ticket: TicketSummary): ticket is ClosedTicket {
  return ticket.closedAt !== null && CLOSED.has(ticket.status);
}

function midnight(iso: string): number {
  const date = new Date(iso);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
