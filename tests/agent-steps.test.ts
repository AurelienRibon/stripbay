import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readSteps, ticketActivity } from '../src/core/agent-steps';
import { USER } from '../src/core/context';
import { addEntry } from '../src/core/journal';
import { createTicket } from '../src/core/tickets';
import { transcriptPath } from '../src/core/transcript-tail';
import { agent, liveMap, tempDir, testStore } from './helpers';

const CWD = '/repo/.claude/worktrees/stoic-1';

describe('agent steps', () => {
  test('read tools and long thoughts from the end of the transcript, ended or running', () => {
    const path = transcript([
      tool('t0', 'Bash', { command: 'ls', description: 'List files' }, '10:00:00'),
      result('t0', '10:00:01'),
      thinking(800, '10:00:02'), // a pause between two tools
      thinking(12_000, '10:00:20'),
      tool('t1', 'Read', { file_path: `${CWD}/src/chart.ts` }, '10:00:21'),
      result('t1', '10:00:22', true),
      { ...tool('sub', 'Bash', { command: 'pwd' }, '10:00:23'), isSidechain: true },
      tool('t2', 'mcp__claude-in-chrome__navigate', { url: 'http://localhost:7900' }, '10:00:24'),
      result('t2', '10:00:25'),
      tool('t3', 'Bash', { command: 'bun test' }, '10:00:26'),
    ]);
    expect(readSteps(path).steps).toEqual([
      {
        id: 'u-10:00:20',
        kind: 'thought',
        label: 'Thought',
        at: '2026-11-13T10:00:08.000Z',
        endedAt: at('10:00:20'),
        error: false,
      },
      { id: 't1', kind: 'read', label: 'Read src/chart.ts', at: at('10:00:21'), endedAt: at('10:00:22'), error: true },
      {
        id: 't2',
        kind: 'tool',
        label: 'navigate http://localhost:7900',
        at: at('10:00:24'),
        endedAt: at('10:00:25'),
        error: false,
      },
      { id: 't3', kind: 'command', label: 'bun test', at: at('10:00:26'), endedAt: null, error: false },
    ]);
  });

  test('read further back when the end of the transcript holds too few steps', () => {
    const steps = ['a', 'b', 'c', 'd'].map((id) => tool(id, 'Bash', { description: `Step ${id}` }, '10:00:00'));
    const bulky = { type: 'attachment', attachment: { type: 'note', content: 'x'.repeat(200_000) } };
    expect(readSteps(transcript([...steps, bulky])).steps.map((step) => step.label)).toEqual([
      'Step a',
      'Step b',
      'Step c',
      'Step d',
    ]);
    expect(readSteps(transcript([steps[0] ?? {}])).steps).toHaveLength(1);
    expect(readSteps(join(tempDir(), 'missing.jsonl'))).toEqual({
      steps: [],
      turn: { startedAt: null, endedAt: null },
    });
  });

  test('tell when the latest turn started, and when it ended', () => {
    const first = [prompt('09:59:00'), tool('t0', 'Bash', { command: 'ls' }, '10:00:00'), result('t0', '10:00:01')];
    const rested = [...first, turnEnd('10:00:05')];
    expect(readSteps(transcript(first)).turn).toEqual({ startedAt: at('09:59:00'), endedAt: null });
    expect(readSteps(transcript(rested)).turn).toEqual({ startedAt: at('09:59:00'), endedAt: at('10:00:05') });
    const woken = [...rested, { ...prompt('10:15:00'), origin: { kind: 'task-notification' } }];
    expect(readSteps(transcript(woken)).turn).toEqual({ startedAt: at('10:15:00'), endedAt: null });
    const subagent = { ...turnEnd('10:15:02'), isSidechain: true };
    expect(readSteps(transcript([...woken, subagent])).turn.endedAt).toBeNull();
  });

  test('follow only a running session that worked on the ticket', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    addEntry(store, id, { kind: 'progress', title: 'p' }, agent('s1'));
    const projects = join(tempDir(), 'projects');
    write(transcriptPath(projects, 's1', CWD), [tool('t0', 'Bash', { description: 'Run the tests' }, '10:00:00')]);
    const live = liveMap({ sessionId: 's1', cwd: CWD, status: 'busy' });

    expect(ticketActivity(store, id, 's1', live, projects)).toMatchObject({
      status: 'busy',
      apiError: null,
      steps: [{ label: 'Run the tests', endedAt: null }],
    });
    expect(ticketActivity(store, id, 's1', liveMap(), projects)).toBeNull();
    expect(() => ticketActivity(store, id, 'elsewhere', live, projects)).toThrow(
      `No session elsewhere worked on ${id}`,
    );
  });
});

function transcript(records: object[]): string {
  const path = join(tempDir(), 'projects', '-repo', 's.jsonl');
  write(path, records);
  return path;
}

function write(path: string, records: object[]): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, records.map((record) => `${JSON.stringify({ cwd: CWD, ...record })}\n`).join(''));
}

function at(time: string): string {
  return `2026-11-13T${time}.000Z`;
}

function tool(id: string, name: string, input: object, time: string): object {
  const block = { type: 'tool_use', id, name, input };
  return { type: 'assistant', timestamp: at(time), message: { role: 'assistant', content: [block] } };
}

function result(id: string, time: string, error = false): object {
  const block = { type: 'tool_result', tool_use_id: id, content: 'ok', is_error: error };
  return { type: 'user', timestamp: at(time), message: { role: 'user', content: [block] } };
}

// What opens a turn: a prompt, or a notification that wakes the session up.
function prompt(time: string): object {
  const turnPosition = { promptIndex: 1, turnIndex: 1 };
  return { type: 'user', timestamp: at(time), turnPosition, message: { role: 'user', content: 'Work on STOIC-1' } };
}

function turnEnd(time: string): object {
  return { type: 'system', subtype: 'turn_duration', timestamp: at(time), durationMs: 5000 };
}

function thinking(ms: number, time: string): object {
  const block = { type: 'thinking', thinking: '', signature: 'x' };
  return {
    type: 'assistant',
    uuid: `u-${time}`,
    timestamp: at(time),
    thinkingDurationMs: ms,
    message: { role: 'assistant', content: [block] },
  };
}
