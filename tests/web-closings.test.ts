import { describe, expect, test } from 'bun:test';
import type { TicketStatus, TicketSummary } from '../src/core/types';
import { closingBars, fittingScale, latestClosed, SCALES } from '../web/src/app/closings';

// Local times: the bars follow the owner's days, whatever the zone the tests run in. NOW is a Monday.
const NOW = new Date(2026, 11, 7, 15, 0).getTime();

function at(daysAgo: number, hour = 9): string {
  return new Date(2026, 11, 7 - daysAgo, hour, 30).toISOString();
}

function ids(tickets: TicketSummary[] | undefined): string[] {
  return (tickets ?? []).map((ticket) => ticket.id);
}

describe('closingBars', () => {
  test('draws a bar a day over four weeks, a week over six months, a month over a year, the current one last', () => {
    const tickets = [closed('STORM-1', 'done', at(0))];
    const days = closingBars(tickets, NOW, 'day');
    expect(days).toHaveLength(SCALES.day.bars);
    expect(days.at(-1)?.start).toBe(new Date(2026, 11, 7).getTime());
    expect(days[0]?.start).toBe(new Date(2026, 10, 10).getTime());
    const weeks = closingBars(tickets, NOW, 'week');
    expect(weeks).toHaveLength(26);
    expect(weeks.at(-1)?.start).toBe(new Date(2026, 11, 7).getTime()); // that Monday
    expect(weeks.at(-2)?.start).toBe(new Date(2026, 10, 30).getTime());
    const months = closingBars(tickets, NOW, 'month');
    expect(months).toHaveLength(12);
    expect(months.at(-1)?.start).toBe(new Date(2026, 11, 1).getTime());
    expect(months[0]?.start).toBe(new Date(2026, 0, 1).getTime());
  });

  test('puts each closed ticket in the bar it closed in, done and dropped apart', () => {
    const tickets = [
      closed('STORM-1', 'done', at(0)),
      closed('STORM-2', 'dropped', at(0, 0)),
      closed('STORM-3', 'done', at(1, 23)), // Sunday: the week before
      closed('STORM-4', 'done', at(27)),
    ];
    const days = closingBars(tickets, NOW, 'day');
    expect(ids(days.at(-1)?.done)).toEqual(['STORM-1']);
    expect(ids(days.at(-1)?.dropped)).toEqual(['STORM-2']);
    expect(ids(days.at(-2)?.done)).toEqual(['STORM-3']);
    expect(ids(days[0]?.done)).toEqual(['STORM-4']);
    const weeks = closingBars(tickets, NOW, 'week');
    expect(ids(weeks.at(-1)?.done)).toEqual(['STORM-1']);
    expect(ids(weeks.at(-2)?.done)).toEqual(['STORM-3']);
    const months = closingBars(tickets, NOW, 'month');
    expect(ids(months.at(-1)?.done)).toEqual(['STORM-1', 'STORM-3']);
    expect(ids(months.at(-2)?.done)).toEqual(['STORM-4']); // 10 Nov
  });

  test('leaves out open tickets, and those closed before its first bar', () => {
    const days = closingBars([closed('STORM-1', 'doing', at(1)), closed('STORM-2', 'done', at(28))], NOW, 'day');
    expect(days.every((day) => !day.done.length && !day.dropped.length)).toBe(true);
  });

  test("marks the bars over before the app's first ticket", () => {
    const days = closingBars([closed('STORM-1', 'done', at(0), at(3, 10))], NOW, 'day');
    expect(days.filter((day) => day.before)).toHaveLength(SCALES.day.bars - 4);
    expect(days.at(-4)?.before).toBe(false); // the day it was created
  });
});

describe('fittingScale', () => {
  test('keeps days when they fill, half of them since the app started at least', () => {
    const busy = [0, 1, 2, 4, 5].map((day) => closed(`STORM-${day}`, 'done', at(day), at(9)));
    expect(fittingScale(busy, NOW)).toBe('day'); // 5 days of 10
  });

  test('goes to weeks, then months, for a slower pace', () => {
    const weekly = [0, 8, 15, 22].map((day) => closed(`STORM-${day}`, 'done', at(day), at(30)));
    expect(fittingScale(weekly, NOW)).toBe('week');
    const rare = [0, 40, 100].map((day) => closed(`STORM-${day}`, 'done', at(day), at(120)));
    expect(fittingScale(rare, NOW)).toBe('month');
  });
});

describe('latestClosed', () => {
  test('lists the last closed first, open ones left out', () => {
    const tickets = [
      closed('STORM-1', 'done', at(3, 9)),
      closed('STORM-2', 'todo', null),
      closed('STORM-3', 'dropped', at(0, 9)),
      closed('STORM-4', 'done', at(40, 9)),
    ];
    expect(latestClosed(tickets, 2).map((ticket) => ticket.id)).toEqual(['STORM-3', 'STORM-1']);
  });
});

function closed(id: string, status: TicketStatus, closedAt: string | null, createdAt = at(60)): TicketSummary {
  return {
    id,
    app: 'storm',
    seq: 1,
    type: 'feature',
    status,
    priority: 'normal',
    title: id,
    body: '',
    tags: [],
    branch: null,
    slug: null,
    pendingAgent: null,
    startAt: null,
    createdBy: 'user',
    createdAt,
    updatedAt: createdAt,
    closedAt,
    waiting: null,
    eventCount: 0,
    artifactCount: 0,
    lastEvent: null,
    openRequests: 0,
    sessions: [],
    prs: [],
    rewriting: false,
  };
}
