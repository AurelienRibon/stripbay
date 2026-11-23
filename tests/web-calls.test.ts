import { describe, expect, test } from 'bun:test';
import type { EventKind, RequestEnd, TicketDetail, TicketEvent, TicketStatus } from '../src/core/types';
import { callKind, callsOf } from '../web/src/overview/calls';

describe('what needs the owner', () => {
  test('lists a question first, then requests, then stuck merges, then reviews, the latest first in each', () => {
    const working = ticket('STORM-1', 'doing', '2026-01-01T10:00:00Z', [
      event(1, 'request', '2026-01-01T08:00:00Z'),
      event(2, 'request', '2026-01-01T09:00:00Z'),
      event(3, 'request', '2026-01-01T09:30:00Z', { at: '2026-01-01T09:40:00Z', by: 'agent' }),
    ]);
    const review = ticket('STORM-2', 'review', '2026-01-01T11:00:00Z', [event(4, 'request', '2026-01-01T07:00:00Z')]);
    const question = ticket('STORM-3', 'blocked', '2026-01-01T06:00:00Z', [
      event(5, 'question', '2026-01-01T06:00:00Z'),
    ]);
    const unmerged = ticket('STORM-4', 'done', '2026-01-01T12:00:00Z', []);

    const calls = callsOf([working, review, question, unmerged], new Set(['STORM-2', 'STORM-3', 'STORM-4']));

    expect(calls.map((call) => [callKind(call), call.ticket.id, call.request?.id ?? null])).toEqual([
      ['question', 'STORM-3', null],
      ['request', 'STORM-1', 2],
      ['request', 'STORM-1', 1],
      ['request', 'STORM-2', 4],
      ['unmerged', 'STORM-4', null],
      ['review', 'STORM-2', null],
    ]);
  });

  test('a ticket its agent follows up on waits on the owner for its stuck merge, not for a review', () => {
    const followed = ticket('STORM-1', 'doing', '2026-01-01T10:00:00Z', []);
    expect(callKind({ ticket: followed, request: null })).toBe('unmerged');
  });

  test('leaves out a ticket that waits for nothing: its requests are handled', () => {
    const handled = event(1, 'request', '2026-01-01T08:00:00Z', { at: '2026-01-01T09:00:00Z', by: 'user' });
    expect(callsOf([ticket('STORM-1', 'doing', '2026-01-01T10:00:00Z', [handled])], new Set())).toEqual([]);
  });
});

function ticket(id: string, status: TicketStatus, updatedAt: string, events: TicketEvent[]): TicketDetail {
  return {
    id,
    app: 'storm',
    seq: 1,
    type: 'bug',
    status,
    priority: 'normal',
    title: id,
    body: '',
    tags: [],
    branch: null,
    slug: null,
    pendingAgent: null,
    createdBy: 'user',
    createdAt: updatedAt,
    updatedAt,
    closedAt: null,
    appTags: [],
    agentInstructions: '',
    events,
    sessions: [],
    prs: [],
    threads: [],
  };
}

function event(id: number, kind: EventKind, createdAt: string, handled: RequestEnd | null = null): TicketEvent {
  const blank = { ticketId: 'STORM-1', author: 'agent' as const, title: '', body: '', sessionId: null, artifacts: [] };
  return { ...blank, id, kind, createdAt, handled, denied: null };
}
