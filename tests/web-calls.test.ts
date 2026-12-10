import { describe, expect, test } from 'bun:test';
import type { EventKind, RequestEnd, TicketDetail, TicketEvent, TicketStatus } from '../src/core/types';
import { backstory, callKey, callKind, callsOf, splitByAge, waitingSince, type Call } from '../web/src/overview/calls';
import { isOpen, keepOpen, toggleCall } from '../web/src/overview/state';

describe('what needs the owner', () => {
  test('lists the calls by when they started waiting, the latest first, whatever their kind', () => {
    const working = ticket('STORM-1', 'doing', '2026-01-01T10:00:00Z', [
      event(1, 'request', '2026-01-01T08:00:00Z'),
      event(2, 'request', '2026-01-01T09:00:00Z'),
      event(3, 'request', '2026-01-01T09:30:00Z', { at: '2026-01-01T09:40:00Z', by: 'agent' }),
    ]);
    const review = ticket('STORM-2', 'review', '2026-01-01T11:00:00Z', [
      event(4, 'request', '2026-01-01T07:00:00Z'),
      event(5, 'summary', '2026-01-01T08:30:00Z'),
    ]);
    const question = ticket('STORM-3', 'blocked', '2026-01-01T06:00:00Z', [
      event(6, 'question', '2026-01-01T06:00:00Z'),
    ]);
    const unmerged = ticket('STORM-4', 'done', '2026-01-01T12:00:00Z', []);

    const calls = callsOf([working, review, question, unmerged], new Set(['STORM-2', 'STORM-3', 'STORM-4']));

    expect(calls.map((call) => [callKind(call), callKey(call)])).toEqual([
      ['unmerged', 'STORM-4'],
      ['request', 'STORM-1/2'],
      ['review', 'STORM-2'],
      ['request', 'STORM-1/1'],
      ['request', 'STORM-2/4'],
      ['question', 'STORM-3'],
    ]);
  });

  test('a question waits since it was asked: a comment on its ticket since does not move it up', () => {
    const asked = event(1, 'question', '2026-01-01T06:00:00Z');
    const commented = ticket('STORM-1', 'blocked', '2026-01-03T09:00:00Z', [
      asked,
      event(2, 'comment', '2026-01-03T09:00:00Z'),
    ]);
    const later = ticket('STORM-2', 'blocked', '2026-01-02T06:00:00Z', [event(3, 'question', '2026-01-02T06:00:00Z')]);

    const calls = callsOf([commented, later], new Set(['STORM-1', 'STORM-2']));

    expect(calls.map(callKey)).toEqual(['STORM-2', 'STORM-1']);
    expect(waitingSince({ ticket: commented, request: null })).toBe(asked.createdAt);
  });

  test('an urgent ticket comes first, however long it waits', () => {
    const urgent = { ...ticket('STORM-1', 'blocked', '2026-01-01T06:00:00Z', []), priority: 'urgent' as const };
    const recent = ticket('STORM-2', 'review', '2026-01-05T06:00:00Z', []);
    expect(callsOf([recent, urgent], new Set(['STORM-1', 'STORM-2'])).map(callKey)).toEqual(['STORM-1', 'STORM-2']);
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

describe('the calls that fold for their age', () => {
  const at = Date.parse('2026-01-10T12:00:00Z');
  const fresh = call('STORM-1', '2026-01-09T12:00:00Z');
  const old = call('STORM-2', '2026-01-07T11:00:00Z');

  test('a call that waits for more than 3 days folds behind the fresher ones', () => {
    expect(splitByAge([fresh, old], at)).toEqual({ fresh: [fresh], older: [old] });
  });

  test('with nothing fresh, the old ones stay in sight', () => {
    expect(splitByAge([old], at)).toEqual({ fresh: [old], older: [] });
  });

  test('an urgent ticket never folds', () => {
    const urgent: Call = { ...old, ticket: { ...old.ticket, priority: 'urgent' } };
    expect(splitByAge([fresh, urgent], at)).toEqual({ fresh: [fresh, urgent], older: [] });
  });
});

describe('how a call got there', () => {
  test('tells the steps journaled besides the one the call shows, the oldest first', () => {
    const blocked = ticket('STORM-1', 'blocked', '2026-01-03T00:00:00Z', [
      event(1, 'system', '2026-01-01T00:00:00Z'),
      event(2, 'question', '2026-01-01T01:00:00Z'),
      event(3, 'comment', '2026-01-01T02:00:00Z'),
      event(4, 'progress', '2026-01-02T00:00:00Z'),
      event(5, 'question', '2026-01-03T00:00:00Z'),
    ]);
    expect(backstory({ ticket: blocked, request: null }).map((step) => step.id)).toEqual([2, 3, 4]);
  });
});

describe('which calls are open', () => {
  test('the one at the top is open by itself, until the owner folds it', () => {
    expect(isOpen('TOP-1', true)).toBe(true);
    expect(isOpen('TOP-1', false)).toBe(false);
    toggleCall('TOP-1', true);
    expect(isOpen('TOP-1', true)).toBe(false);
    toggleCall('TOP-1', true);
    expect(isOpen('TOP-1', true)).toBe(true);
  });

  test('one the owner works in stays open when another takes the top', () => {
    keepOpen('TOP-2');
    expect(isOpen('TOP-2', false)).toBe(true);
    toggleCall('TOP-2', false);
    expect(isOpen('TOP-2', false)).toBe(false);
  });
});

// A question asked at `askedAt`.
function call(id: string, askedAt: string): Call {
  return { ticket: ticket(id, 'blocked', askedAt, [event(1, 'question', askedAt)]), request: null };
}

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
    startAt: null,
    waiting: null,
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
    localMerge: null,
  };
}

function event(id: number, kind: EventKind, createdAt: string, handled: RequestEnd | null = null): TicketEvent {
  const blank = { ticketId: 'STORM-1', author: 'agent' as const, title: '', body: '', sessionId: null, artifacts: [] };
  return { ...blank, id, kind, createdAt, handled, denied: null };
}
