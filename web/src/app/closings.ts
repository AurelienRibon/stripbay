import type { TicketSummary } from '../../../src/core/types';
import { CLOSED } from '../lib/meta';

// What an app closed over time, as the column beside its list draws it: a bar a day over four weeks, a week over
// six months, or a month over a year. An app opens on the finest scale its pace fills.

export type Scale = 'day' | 'week' | 'month';

export const SCALES: Record<Scale, { bars: number; label: string }> = {
  day: { bars: 28, label: 'Days' },
  week: { bars: 26, label: 'Weeks' },
  month: { bars: 12, label: 'Months' },
};

export const SCALE_ORDER: Scale[] = ['day', 'week', 'month']; // the finest first

export type ClosedTicket = TicketSummary & { closedAt: string };

export interface ClosingBar {
  start: number; // the local midnight its day, week (from Monday) or month starts at, in ms
  done: ClosedTicket[];
  dropped: ClosedTicket[];
  before: boolean; // over before the app's first ticket: nothing could close then
}

// The tickets closed (done or dropped) in each of the last bars of the scale, the oldest first, the current one
// last.
export function closingBars(tickets: TicketSummary[], at: number, scale: Scale): ClosingBar[] {
  const current = startOf(new Date(at), scale);
  const born = Math.min(...tickets.map((ticket) => Date.parse(ticket.createdAt)));
  const bars = Array.from({ length: SCALES[scale].bars }, (_, index): ClosingBar => {
    const start = shifted(current, scale, index - SCALES[scale].bars + 1);
    const next = shifted(current, scale, index - SCALES[scale].bars + 2);
    return { start: start.getTime(), done: [], dropped: [], before: next.getTime() <= born };
  });
  const byStart = new Map(bars.map((bar) => [bar.start, bar]));
  for (const ticket of tickets.filter(isClosed)) {
    const bar = byStart.get(startOf(new Date(ticket.closedAt), scale).getTime());
    if (bar) bar[ticket.status === 'done' ? 'done' : 'dropped'].push(ticket);
  }
  return bars;
}

// The finest scale where at least half the bars since the app's first ticket have something: its pace reads at a
// glance, rather than a few bars lost among empty ones. The coarsest otherwise.
export function fittingScale(tickets: TicketSummary[], at: number): Scale {
  const fits = (scale: Scale) => {
    const lived = closingBars(tickets, at, scale).filter((bar) => !bar.before);
    return lived.filter((bar) => closedOn(bar) > 0).length * 2 >= lived.length;
  };
  return SCALE_ORDER.find(fits) ?? 'month';
}

export function closedOn(bar: ClosingBar): number {
  return bar.done.length + bar.dropped.length;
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

function startOf(date: Date, scale: Scale): Date {
  if (scale === 'month') return new Date(date.getFullYear(), date.getMonth(), 1);
  const monday = scale === 'week' ? (date.getDay() + 6) % 7 : 0;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - monday);
}

// The start of the bar `count` bars after the one starting at `start` (before it when negative).
function shifted(start: Date, scale: Scale, count: number): Date {
  if (scale === 'month') return new Date(start.getFullYear(), start.getMonth() + count, 1);
  const days = scale === 'week' ? 7 * count : count;
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + days);
}
