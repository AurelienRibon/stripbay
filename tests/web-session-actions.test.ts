import { describe, expect, test } from 'bun:test';
import type { LiveState, TerminalSettings, TicketSession } from '../src/core/types';
import { sessionBlockers } from '../web/src/ticket/session-actions';

const OPEN = { status: 'doing' as const };
const GHOSTTY: TerminalSettings = { chosen: 'ghostty', installed: ['ghostty'] };

describe('agent card actions', () => {
  test('a session that ended resumes, opens and is deleted, but does not stop', () => {
    expect(sessionBlockers(OPEN, session(null), GHOSTTY)).toEqual({
      terminal: null,
      resume: null,
      retry: 'It is not listening: resume it instead.',
      stop: 'It is not running anymore.',
      delete: null,
    });
  });

  test('a session at work in the background stops, and says why the rest waits', () => {
    expect(sessionBlockers(OPEN, session(live('busy', 'job-1'), true), GHOSTTY)).toEqual({
      terminal: null,
      resume: 'It is in the middle of a turn.',
      retry: 'It is in the middle of a turn.',
      stop: null,
      delete: 'It is still running: stop it first.',
    });
  });

  test('a session stopped on an error is told to retry only while it listens', () => {
    const stalled = { ...live('shell', 'job-1'), apiError: { message: 'API Error: 529 Overloaded', at: 'now' } };
    expect(sessionBlockers(OPEN, session(stalled, true), GHOSTTY).retry).toBeNull();
    expect(sessionBlockers(OPEN, session(stalled), GHOSTTY).retry).toBe('It is not listening: resume it instead.');
    expect(sessionBlockers(OPEN, session({ ...stalled, jobId: null }, true), GHOSTTY).retry).toBeNull();
  });

  test('a session in a terminal is driven from there', () => {
    const blockers = sessionBlockers(OPEN, session(live('idle', null)), GHOSTTY);
    expect(blockers.terminal).toBe('It runs in a terminal already: go on there.');
    expect(blockers.stop).toBe('It runs in a terminal, not in the background: stop it there.');
    expect(blockers.delete).toBe('It is still running in a terminal: end it there first.');
  });

  test('the terminal is greyed out where Stripbay opens none, not while its settings load', () => {
    expect(sessionBlockers(OPEN, session(null), { chosen: null, installed: [] }).terminal).toBe(
      'Stripbay can open no terminal on this machine.',
    );
    expect(sessionBlockers(OPEN, session(null), undefined).terminal).toBeNull();
  });

  test('an approved ticket may still have work for its session, a dropped one has none', () => {
    expect(sessionBlockers({ status: 'done' }, session(null), GHOSTTY).resume).toBeNull();
    expect(sessionBlockers({ status: 'dropped' }, session(null), GHOSTTY).resume).toBe(
      'It has nothing left to do on a dropped ticket.',
    );
  });
});

function session(state: LiveState | null, listening = false): TicketSession {
  return {
    ticketId: 'BAY-1',
    sessionId: 'abc',
    cwd: '/tmp/x',
    branch: null,
    name: null,
    firstSeenAt: '2026-11-17T09:00:00Z',
    lastSeenAt: '2026-11-17T09:00:00Z',
    seenEventId: 0,
    listening,
    claimed: false,
    claimedElsewhere: false,
    live: state,
  };
}

function live(status: string, jobId: string | null): LiveState {
  return { pid: 1, status, name: null, jobId, setup: null, context: null, apiError: null };
}
