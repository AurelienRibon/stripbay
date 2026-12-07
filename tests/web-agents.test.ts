import { describe, expect, test } from 'bun:test';
import type { Agent, AgentTicket, LiveState, TicketStatus } from '../src/core/types';
import { compareAgents, standingOf } from '../web/src/agents/standing';
import { pathTail } from '../web/src/lib/format';

describe('agent standing', () => {
  test('an agent at work is in Working, listening or not', () => {
    expect(standingOf(agent('busy', [ticket('doing', { listening: true })]))).toMatchObject({
      label: 'working',
      presence: 'listening',
      detail: 'listening to you',
      trouble: false,
      group: 'working',
    });
    expect(standingOf(agent('busy', [ticket('doing')]))).toMatchObject({
      presence: 'deaf',
      detail: 'not listening',
      trouble: false,
      group: 'working',
    });
  });

  test('an agent stopped on an API error needs attention, and tells the error', () => {
    const stalled = agent('idle', [ticket('doing', { listening: true })], 'API Error: 403');
    expect(standingOf(stalled)).toMatchObject({
      label: 'stopped on an error',
      activity: 'stalled',
      presence: 'stalled',
      detail: 'API Error: 403',
      trouble: true,
      group: 'attention',
    });
  });

  test('an agent stopped on the owner needs attention', () => {
    const waiting = standingOf(agent('waiting', [ticket('doing', { listening: true })]));
    expect(waiting).toMatchObject({ label: 'needs you', presence: 'needs-you', trouble: true, group: 'attention' });
  });

  test('an agent at rest needs attention when it hears nothing of its open tickets', () => {
    expect(standingOf(agent('idle', [ticket('review')]))).toMatchObject({
      label: 'idle',
      presence: 'deaf',
      detail: 'not listening: your comments wait',
      group: 'attention',
    });
    expect(standingOf(agent('shell', [ticket('review', { listening: true })]))).toMatchObject({
      label: 'idle',
      presence: 'listening',
      group: 'idle',
    });
  });

  test('an agent with no ticket, or only closed ones, is nothing to worry about', () => {
    expect(standingOf(agent('idle', []))).toMatchObject({ presence: 'neutral', detail: '', group: 'idle' });
    expect(standingOf(agent('idle', [ticket('done')]))).toMatchObject({ presence: 'neutral', group: 'idle' });
    expect(standingOf(agent('busy', []))).toMatchObject({ presence: 'neutral', group: 'working' });
  });

  test('an agent that ended needs attention only while it holds a ticket', () => {
    expect(standingOf(agent(null, [ticket('review')]))).toMatchObject({
      label: 'ended',
      presence: null,
      trouble: false,
      group: 'ended',
    });
    expect(standingOf(agent(null, [ticket('doing', { claimed: true })]))).toMatchObject({
      detail: 'gone while it held STORM-1',
      trouble: true,
      group: 'attention',
    });
  });

  test('a status Claude Code adds later shows as it names it, among the idle', () => {
    expect(standingOf(agent('compacting', []))).toMatchObject({ label: 'compacting', group: 'idle' });
  });
});

describe('agent order', () => {
  test('is by app then name, the agents of no app last, whatever they were last seen', () => {
    const named = (name: string, app: string | null): Agent => ({ ...agent('idle', []), sessionId: name, name, app });
    const sorted = [named('b', 'storm'), named('z', null), named('a', 'storm'), named('c', 'brick')].sort(
      compareAgents,
    );
    expect(sorted.map((each) => each.name)).toEqual(['c', 'a', 'b', 'z']);
  });
});

describe('path tail', () => {
  test('keeps a short path whole and the end of a long one', () => {
    expect(pathTail('/Users/me/Dev/storm')).toBe('~/Dev/storm');
    expect(pathTail('/Users/me/Dev/storm/.claude/worktrees/dock-7')).toBe('…/worktrees/dock-7');
    expect(pathTail('/tmp')).toBe('/tmp');
  });
});

function agent(status: string | null, tickets: AgentTicket[], error: string | null = null): Agent {
  const apiError = error === null ? null : { message: error, at: '2026-01-01T00:00:00.000Z' };
  const live: LiveState | null =
    status === null ? null : { pid: 1, status, name: null, jobId: null, setup: null, context: null, apiError };
  return {
    sessionId: 's1',
    name: null,
    cwd: '/x',
    app: 'storm',
    branch: null,
    live,
    launched: false,
    activeAt: '2026-01-01T00:00:00.000Z',
    tickets,
    lastEntry: null,
  };
}

function ticket(status: TicketStatus, standing: Partial<Pick<AgentTicket, 'claimed' | 'listening'>> = {}): AgentTicket {
  return { id: 'STORM-1', app: 'storm', title: 't', status, claimed: false, listening: false, prs: [], ...standing };
}
