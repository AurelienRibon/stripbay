import { describe, expect, test } from 'bun:test';
import type { AgentStep, AgentTurn, SessionActivity } from '../src/core/types';
import { tickerLines } from '../web/src/lib/ticker';
import { duration, secondsAgo } from '../web/src/lib/time';

const NOW = Date.parse('2026-11-13T10:10:00.000Z');
// The last message of the timeline, before any step unless a test says otherwise.
const LONG_AGO = iso(-3600);
// A turn begun before the steps read, still running.
const NO_TURN: AgentTurn = { startedAt: null, endedAt: null };

describe('agent ticker', () => {
  const steps: AgentStep[] = [
    step('a', 'edit', 'Edit src/chart.ts', -400, -399),
    step('b', 'thought', 'Thought', -212, -200),
    step('c', 'command', 'Run the tests', -190, -2, true),
    step('d', 'command', 'Push the branch', -34, null),
  ];

  test('the step running now under the three before it, each with its time', () => {
    expect(tickerLines(activity('busy', steps), true, LONG_AGO, NOW)).toEqual([
      { id: 'a', icon: 'edit', label: 'Edit src/chart.ts', time: '6 min ago', tone: null, failed: false },
      { id: 'b', icon: 'thought', label: 'Thought for 12s', time: '3 min ago', tone: null, failed: false },
      { id: 'c', icon: 'command', label: 'Run the tests', time: 'now', tone: null, failed: true },
      { id: 'd', icon: 'command', label: 'Push the branch', time: 'for 34s', tone: 'working', failed: false },
    ]);
  });

  test('between two tools, the agent works on since its last step', () => {
    const done = steps.slice(0, 3);
    expect(tickerLines(activity('busy', done), false, LONG_AGO, NOW).at(-1)).toEqual({
      id: 'working',
      icon: 'tool',
      label: 'Working',
      time: 'for 2s',
      tone: 'working',
      failed: false,
    });
  });

  test('a session stopped on the owner, on an API error, or done with its turn', () => {
    expect(tickerLines(activity('waiting', steps), true, LONG_AGO, NOW).at(-1)).toMatchObject({
      id: 'd',
      label: 'Waiting for you: Push the branch',
      tone: 'waiting',
    });
    const error = { message: 'API Error: 529', at: '2026-11-13T10:05:00.000Z' };
    expect(tickerLines({ ...activity('idle', steps), apiError: error }, true, LONG_AGO, NOW).at(-1)).toMatchObject({
      label: 'Stopped on an API error',
      time: 'for 5m 00s',
      tone: 'stalled',
    });
    const idle = tickerLines(activity('idle', steps.slice(0, 3)), true, LONG_AGO, NOW);
    expect(idle.map((line) => line.id)).toEqual(['a', 'b', 'c', 'idle']);
    expect(idle.at(-1)).toMatchObject({ icon: 'listening', label: 'Idle, listening for your comments' });
    expect(tickerLines(activity('idle', []), false, LONG_AGO, NOW)).toEqual([
      { id: 'idle', icon: 'idle', label: 'Idle', time: '', tone: 'idle', failed: false },
    ]);
  });

  test('done with its turn, the commands it left running in the background are what goes on', () => {
    const shells = [
      { id: 'x', label: 'Re-decode the 31 days', at: iso(-2400) },
      { id: 'c', label: 'Run the tests', at: iso(-190) }, // the step that started it, folded into the last line
    ];
    const sitting = { ...activity('shell', steps.slice(0, 3)), shells };
    const lines = tickerLines(sitting, true, LONG_AGO, NOW);
    expect(lines.map((line) => line.id)).toEqual(['a', 'b', 'background']);
    expect(lines.at(-1)).toEqual({
      id: 'background',
      icon: 'command',
      label: 'Background: Re-decode the 31 days, Run the tests',
      time: 'for 40 min',
      tone: 'background',
      failed: false,
    });
    const error = { message: 'API Error: 529', at: iso(-30) };
    expect(tickerLines({ ...sitting, apiError: error }, true, LONG_AGO, NOW).at(-1)?.tone).toBe('stalled');
  });

  test('a message in the middle of a turn changes nothing', () => {
    const turn = { startedAt: iso(-500), endedAt: null };
    const lines = tickerLines(activity('busy', steps, turn), true, iso(-150), NOW);
    expect(lines.map((line) => [line.id, line.time])).toEqual([
      ['a', '6 min ago'],
      ['b', '3 min ago'],
      ['c', 'now'],
      ['d', 'for 34s'],
    ]);
    const done = activity('busy', steps.slice(0, 3), turn);
    expect(tickerLines(done, true, iso(-1), NOW).at(-1)).toMatchObject({ label: 'Working', time: 'for 2s' });
  });

  test('woken up after a rest, the agent starts over and works since it woke up', () => {
    const before = [step('a', 'command', 'Open the pull request', -900, -899)];
    const woken = activity('busy', before, { startedAt: iso(-3), endedAt: null });
    expect(tickerLines(woken, true, iso(-4), NOW)).toEqual([
      { id: 'working', icon: 'tool', label: 'Working', time: 'for 3s', tone: 'working', failed: false },
    ]);
    const since = activity('busy', [...before, step('b', 'read', 'Read README.md', -2, -1)], woken.turn);
    expect(tickerLines(since, true, iso(-4), NOW).map((line) => [line.id, line.time])).toEqual([
      ['b', 'now'],
      ['working', 'for 1s'],
    ]);
  });

  test('resting, the agent keeps the steps of its last turn until anything else happens on the ticket', () => {
    const before = [step('a', 'command', 'Open the pull request', -900, -899)];
    const rested = activity('idle', before, { startedAt: iso(-1000), endedAt: iso(-840) });
    expect(tickerLines(rested, true, iso(-950), NOW).map((line) => [line.id, line.time])).toEqual([
      ['a', '14 min ago'],
      ['idle', 'for 14 min'],
    ]);
    expect(tickerLines(rested, true, iso(-5), NOW).map((line) => line.id)).toEqual(['idle']);
    const twoTurns = activity('idle', [...before, step('b', 'read', 'Read README.md', -60, -59)], {
      startedAt: iso(-90),
      endedAt: iso(-50),
    });
    expect(tickerLines(twoTurns, true, iso(-950), NOW).map((line) => line.id)).toEqual(['b', 'idle']);
    const cutShort = activity('idle', before, { startedAt: iso(-1000), endedAt: null });
    expect(tickerLines(cutShort, true, iso(-950), NOW).map((line) => line.id)).toEqual(['a', 'idle']);
    expect(tickerLines(cutShort, true, iso(-880), NOW).map((line) => line.id)).toEqual(['idle']);
  });

  test('times to the second while recent', () => {
    expect([0, 4_999, 12_400, 61_000, 7_300_000].map(secondsAgo)).toEqual([
      'now',
      'now',
      '12s ago',
      '1 min ago',
      '2 h ago',
    ]);
    expect([-5, 34_000, 125_000, 900_000, 7_300_000].map(duration)).toEqual(['0s', '34s', '2m 05s', '15 min', '2 h']);
  });
});

function activity(status: string, steps: AgentStep[], turn: AgentTurn = NO_TURN): SessionActivity {
  return { status, apiError: null, steps, said: null, turn, shells: [] };
}

// Seconds from NOW.
function iso(seconds: number): string {
  return new Date(NOW + seconds * 1000).toISOString();
}

// Times in seconds from NOW.
function step(
  id: string,
  kind: AgentStep['kind'],
  label: string,
  at: number,
  endedAt: number | null,
  error = false,
): AgentStep {
  return { id, kind, label, at: iso(at), endedAt: endedAt === null ? null : iso(endedAt), error };
}
