import { describe, expect, test } from 'bun:test';
import type { TicketStatus, TicketSummary } from '../src/core/types';
import { closingDays, HISTORY_DAYS, latestClosed, weekCounts } from '../web/src/app/closings';

// Local times: the bars follow the owner's days, whatever the zone the tests run in.
const NOW = new Date(2026, 11, 7, 15, 0).getTime();

function at(daysAgo: number, hour: number): string {
  return new Date(2026, 11, 7 - daysAgo, hour, 30).toISOString();
}

describe('closingDays', () => {
  test('draws the last 28 days, today last', () => {
    const days = closingDays([], NOW);
    expect(days).toHaveLength(HISTORY_DAYS);
    expect(days.at(-1)?.start).toBe(new Date(2026, 11, 7).getTime());
    expect(days[0]?.start).toBe(new Date(2026, 10, 10).getTime());
  });

  test('puts each closed ticket on the day it closed, done and dropped apart', () => {
    const days = closingDays(
      [
        closed('STORM-1', 'done', at(0, 9)),
        closed('STORM-2', 'dropped', at(0, 0)),
        closed('STORM-3', 'done', at(1, 23)),
        closed('STORM-4', 'done', at(27, 8)),
      ],
      NOW,
    );
    const today = days.at(-1);
    expect(today?.done.map((ticket) => ticket.id)).toEqual(['STORM-1']);
    expect(today?.dropped.map((ticket) => ticket.id)).toEqual(['STORM-2']);
    expect(days.at(-2)?.done.map((ticket) => ticket.id)).toEqual(['STORM-3']);
    expect(days[0]?.done.map((ticket) => ticket.id)).toEqual(['STORM-4']);
  });

  test('leaves out open tickets, and those closed before the four weeks', () => {
    const days = closingDays([closed('STORM-1', 'doing', at(1, 9)), closed('STORM-2', 'done', at(28, 9))], NOW);
    expect(days.every((day) => !day.done.length && !day.dropped.length)).toBe(true);
  });
});

describe('weekCounts', () => {
  test('counts the last seven days and the seven before', () => {
    const tickets = [
      closed('STORM-1', 'done', at(0, 9)),
      closed('STORM-2', 'dropped', at(6, 9)),
      closed('STORM-3', 'done', at(7, 9)),
      closed('STORM-4', 'done', at(13, 9)),
      closed('STORM-5', 'done', at(14, 9)),
    ];
    expect(weekCounts(closingDays(tickets, NOW))).toEqual({ current: 2, previous: 2 });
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

function closed(id: string, status: TicketStatus, closedAt: string | null): TicketSummary {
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
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:00:00Z',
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
