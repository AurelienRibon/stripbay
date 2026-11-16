import { describe, expect, test } from 'bun:test';
import type { AgentStep, SessionActivity } from '../src/core/types';
import { tickerLines } from '../web/src/lib/ticker';
import { duration, secondsAgo } from '../web/src/lib/time';

const NOW = Date.parse('2026-11-13T10:10:00.000Z');

describe('agent ticker', () => {
  const steps: AgentStep[] = [
    step('a', 'edit', 'Edit src/chart.ts', -400, -399),
    step('b', 'thought', 'Thought', -212, -200),
    step('c', 'command', 'Run the tests', -190, -2, true),
    step('d', 'command', 'Push the branch', -34, null),
  ];

  test('the step running now under the three before it, each with its time', () => {
    expect(tickerLines(activity('busy', steps), true, NOW)).toEqual([
      { id: 'a', icon: 'edit', label: 'Edit src/chart.ts', time: '6 min ago', tone: null, failed: false },
      { id: 'b', icon: 'thought', label: 'Thought for 12s', time: '3 min ago', tone: null, failed: false },
      { id: 'c', icon: 'command', label: 'Run the tests', time: 'now', tone: null, failed: true },
      { id: 'd', icon: 'command', label: 'Push the branch', time: 'for 34s', tone: 'working', failed: false },
    ]);
  });

  test('between two tools, the agent works on since its last step', () => {
    const done = steps.slice(0, 3);
    expect(tickerLines(activity('busy', done), false, NOW).at(-1)).toEqual({
      id: 'working',
      icon: 'tool',
      label: 'Working',
      time: 'for 2s',
      tone: 'working',
      failed: false,
    });
  });

  test('a session stopped on the owner, on an API error, or done with its turn', () => {
    expect(tickerLines(activity('waiting', steps), true, NOW).at(-1)).toMatchObject({
      id: 'd',
      label: 'Waiting for you: Push the branch',
      tone: 'waiting',
    });
    const error = { message: 'API Error: 529', at: '2026-11-13T10:05:00.000Z' };
    expect(tickerLines({ ...activity('idle', steps), apiError: error }, true, NOW).at(-1)).toMatchObject({
      label: 'Stopped on an API error',
      time: 'for 5m 00s',
      tone: 'stalled',
    });
    const idle = tickerLines(activity('idle', steps.slice(0, 3)), true, NOW);
    expect(idle.map((line) => line.id)).toEqual(['a', 'b', 'c', 'idle']);
    expect(idle.at(-1)).toMatchObject({ icon: 'listening', label: 'Idle, listening for your comments' });
    expect(tickerLines(activity('idle', []), false, NOW)).toEqual([
      { id: 'idle', icon: 'idle', label: 'Idle', time: '', tone: 'idle', failed: false },
    ]);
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

function activity(status: string, steps: AgentStep[]): SessionActivity {
  return { status, apiError: null, steps };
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
  const iso = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();
  return { id, kind, label, at: iso(at), endedAt: endedAt === null ? null : iso(endedAt), error };
}
