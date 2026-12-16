import { describe, expect, test } from 'bun:test';
import type { EventKind, TicketDetail, TicketEvent, TicketStatus, TicketSummary } from '../src/core/types';
import { backstory, callStrip, leadOf, stripSince, stripToHold, ticketStrip } from '../web/src/overview/strips';

describe('the strip in hand', () => {
  const rack = ['STORM-1', 'STORM-2', 'STORM-3'].map((id) => ticketStrip('working', summary(id)));

  test('the first strip, until the owner picks another', () => {
    expect(stripToHold(rack, null, 0)?.key).toBe('working:STORM-1');
  });

  test('the one held stays in hand, whatever arrives above it', () => {
    const arrived = [ticketStrip('working', summary('STORM-9')), ...rack];
    expect(stripToHold(arrived, 'working:STORM-2', 1)?.key).toBe('working:STORM-2');
  });

  test('gone, the strip that took its place is held, else the last one', () => {
    const [first, , last] = rack;
    expect(stripToHold([first!, last!], 'working:STORM-2', 1)?.key).toBe('working:STORM-3');
    expect(stripToHold([first!], 'working:STORM-3', 2)?.key).toBe('working:STORM-1');
  });

  test('none in an empty rack', () => {
    expect(stripToHold([], 'working:STORM-2', 1)).toBeNull();
  });
});

describe('the name a strip keeps as it moves in the rack', () => {
  test('the strip that follows the status of its ticket keeps it: it flies from one designator to the next', () => {
    const question = callStrip({ ticket: detail('STORM-1', 'blocked', []), request: null });
    const review = callStrip({ ticket: detail('STORM-1', 'review', []), request: null });
    const names = [question, review, ...GROUPS.map((group) => ticketStrip(group, summary('STORM-1')))];
    expect(names.map((strip) => strip.id)).toEqual(Array(5).fill('STORM-1'));
  });

  test('a call that comes on top of it is a strip of its own', () => {
    const working = detail('STORM-1', 'doing', []);
    const request = callStrip({ ticket: working, request: event(7, 'request', '2026-01-01T00:00:00Z') });
    const unmerged = callStrip({ ticket: detail('STORM-1', 'done', []), request: null });
    expect([request.id, unmerged.id]).toEqual(['call:STORM-1/7', 'call:STORM-1']);
  });
});

describe('what the sheet of a strip leads with', () => {
  const events = [
    event(1, 'system', '2026-01-01T00:00:00Z'),
    event(2, 'question', '2026-01-01T01:00:00Z'),
    event(3, 'summary', '2026-01-01T02:00:00Z'),
    event(4, 'progress', '2026-01-02T00:00:00Z'),
    event(5, 'system', '2026-01-03T00:00:00Z'),
  ];

  test('a call: what the agent wrote that the owner answers', () => {
    const blocked = detail('STORM-1', 'blocked', events);
    expect(leadOf(callStrip({ ticket: blocked, request: null }), blocked)?.id).toBe(2);
  });

  test('a ticket in progress: the last step journaled', () => {
    expect(leadOf(ticketStrip('working', summary('STORM-1')), detail('STORM-1', 'doing', events))?.id).toBe(4);
  });

  test('a ticket closed: its last summary', () => {
    expect(leadOf(ticketStrip('done', summary('STORM-1')), detail('STORM-1', 'done', events))?.id).toBe(3);
  });

  test('a ticket set aside: nothing, its reason stands for it', () => {
    expect(leadOf(ticketStrip('waiting', summary('STORM-1')), detail('STORM-1', 'review', events))).toBeNull();
  });

  test('the rest of the journal tells how it got there, the oldest first', () => {
    const closed = detail('STORM-1', 'done', events);
    const lead = leadOf(ticketStrip('done', summary('STORM-1')), closed);
    expect(backstory(closed, lead).map((step) => step.id)).toEqual([2, 4]);
  });

  test('a question asked on the side is beside the work: neither its last step nor part of its story', () => {
    const asked = detail('STORM-1', 'doing', [...events, event(6, 'aside', '2026-01-04T00:00:00Z')]);
    const lead = leadOf(ticketStrip('working', summary('STORM-1')), asked);
    expect(lead?.id).toBe(4);
    expect(backstory(asked, lead).map((step) => step.id)).toEqual([2, 3]);
  });
});

describe('since when a strip is where it is', () => {
  test('a ticket in progress: its last step, a ticket closed: when it was, one set aside: since then', () => {
    const last = { kind: 'progress' as const, title: '', createdAt: '2026-01-02T00:00:00Z' };
    expect(stripSince(ticketStrip('working', { ...summary('STORM-1'), lastEvent: last }))).toBe('2026-01-02T00:00:00Z');
    expect(stripSince(ticketStrip('done', { ...summary('STORM-1'), closedAt: '2026-01-03T00:00:00Z' }))).toBe(
      '2026-01-03T00:00:00Z',
    );
    const waiting = { reason: 'The client answers on Monday', since: '2026-01-04T00:00:00Z' };
    expect(stripSince(ticketStrip('waiting', { ...summary('STORM-1'), waiting }))).toBe('2026-01-04T00:00:00Z');
  });

  test('a call: since the agent asked', () => {
    const blocked = detail('STORM-1', 'blocked', [event(1, 'question', '2026-01-05T00:00:00Z')]);
    expect(stripSince(callStrip({ ticket: blocked, request: null }))).toBe('2026-01-05T00:00:00Z');
  });
});

const GROUPS = ['working', 'done', 'waiting'] as const;

const TICKET = {
  app: 'storm',
  seq: 1,
  type: 'bug' as const,
  priority: 'normal' as const,
  body: '',
  tags: [],
  branch: null,
  slug: null,
  pendingAgent: null,
  startAt: null,
  waiting: null,
  createdBy: 'user' as const,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  closedAt: null,
  sessions: [],
  prs: [],
};

function summary(id: string): TicketSummary {
  const counts = { eventCount: 0, artifactCount: 0, lastEvent: null, openRequests: 0, rewriting: false };
  return { ...TICKET, ...counts, id, status: 'doing', title: id };
}

function detail(id: string, status: TicketStatus, events: TicketEvent[]): TicketDetail {
  return {
    ...TICKET,
    id,
    status,
    title: id,
    appTags: [],
    agentInstructions: '',
    events,
    threads: [],
    localMerge: null,
    conclusion: null,
  };
}

function event(id: number, kind: EventKind, createdAt: string): TicketEvent {
  const blank = { ticketId: 'STORM-1', author: 'agent' as const, title: '', body: '', sessionId: null, artifacts: [] };
  return { ...blank, id, kind, createdAt, handled: null, denied: null, aside: null };
}
