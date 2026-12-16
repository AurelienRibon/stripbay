import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readSteps, ticketActivity } from '../src/core/agent-steps';
import { readBackgroundShells } from '../src/core/background-shells';
import { USER } from '../src/core/context';
import { addEntry } from '../src/core/journal';
import { createTicket } from '../src/core/tickets';
import { transcriptPath } from '../src/core/transcript-tail';
import { agent, liveMap, tempDir, testStore } from './helpers';

const CWD = '/repo/.claude/worktrees/storm-1';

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
      said: null,
      turn: { startedAt: null, endedAt: null },
    });
  });

  test('keep the last words the agent wrote, not those Claude Code wrote in its name', () => {
    const steps = ['a', 'b', 'c', 'd'].map((id) => tool(id, 'Bash', { description: `Step ${id}` }, '10:00:10'));
    const words = [
      says('Reproduced on a Pixel 8.', '10:00:00'),
      says(' Fix in place, running the tests. ', '10:00:05'),
    ];
    expect(readSteps(transcript([...words, ...steps])).said).toEqual({
      text: 'Fix in place, running the tests.',
      at: at('10:00:05'),
    });
    const filler = { ...says('No response requested.', '10:00:20'), message: { model: '<synthetic>' } };
    const apiError = { ...says('API Error: 529 Overloaded', '10:00:21'), isApiErrorMessage: true };
    const subagent = { ...says('Searching the repo.', '10:00:22'), isSidechain: true };
    expect(readSteps(transcript([...words, ...steps, filler, apiError, subagent])).said?.at).toBe(at('10:00:05'));
    expect(readSteps(transcript(steps)).said).toBeNull();
  });

  test('read further back for its last words, past the steps it ran since', () => {
    const steps = ['a', 'b', 'c', 'd'].map((id) => tool(id, 'Bash', { description: `Step ${id}` }, '10:00:10'));
    const bulky = { type: 'attachment', attachment: { type: 'note', content: 'x'.repeat(200_000) } };
    expect(readSteps(transcript([says('Checking the export.', '10:00:00'), bulky, ...steps])).said?.text).toBe(
      'Checking the export.',
    );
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
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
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
    expect(
      ticketActivity(store, id, 's1', liveMap({ sessionId: 's1', cwd: CWD, status: 'shell' }), projects),
    ).toMatchObject({ shells: [] });
    expect(() => ticketActivity(store, id, 'elsewhere', live, projects)).toThrow(
      `No session elsewhere worked on ${id}`,
    );
  });
});

describe('background shells', () => {
  const started = [
    tool('t0', 'Bash', { command: 'bun run regen', description: 'Re-decode the 31 days' }, '10:00:00'),
    backgrounded('t0', 'b0', '10:00:01'),
    tool('t1', 'Bash', { command: 'bun run dev\n--port 7900' }, '10:00:02'),
    backgrounded('t1', 'b1', '10:00:03'),
    tool('t2', 'Monitor', { command: 'tail -f regen.log', description: 'Days done' }, '10:00:04'),
    result('t2', '10:00:05'),
  ];

  test('list the commands sent to the background that still run, with what they do and since when', () => {
    expect(readBackgroundShells(transcript(started), PROCESS_START)).toEqual([
      { id: 't0', label: 'Re-decode the 31 days', at: at('10:00:00') },
      { id: 't1', label: 'bun run dev', at: at('10:00:02') },
    ]);
  });

  test('drop a command notified over, wherever the notification lands, or stopped', () => {
    const monitorEvent = queued(notice('<task-id>b0</task-id>\n<summary>Monitor event</summary>'), '10:01:00');
    expect(ids([...started, monitorEvent])).toEqual(['t0', 't1']);
    expect(ids([...started, queued(over('b0', 'completed'), '10:02:00')])).toEqual(['t1']);
    const delivered = { type: 'attachment', attachment: { type: 'queued_command', prompt: over('b1', 'failed') } };
    expect(ids([...started, { ...delivered, timestamp: at('10:02:00') }])).toEqual(['t0']);
    const prompt = {
      type: 'user',
      timestamp: at('10:02:00'),
      message: { role: 'user', content: over('b0', 'killed') },
    };
    expect(ids([...started, prompt])).toEqual(['t1']);
    const stop = {
      ...result('t3', '10:03:00'),
      toolUseResult: { message: 'Successfully stopped task: b1', task_id: 'b1' },
    };
    expect(ids([...started, tool('t3', 'TaskStop', { task_id: 'b1' }, '10:02:59'), stop])).toEqual(['t0']);
  });

  test('skip a command started before the process, gone with it', () => {
    expect(readBackgroundShells(transcript(started), at('10:00:01')).map((shell) => shell.id)).toEqual(['t1']);
  });

  test('read back to the start of the process, past a bulky end', () => {
    const start = { type: 'user', timestamp: at('09:59:00'), message: { role: 'user', content: 'Work on STORM-1' } };
    const bulky = { type: 'attachment', attachment: { type: 'note', content: 'x'.repeat(200_000) } };
    expect(ids([start, ...started, bulky])).toEqual(['t0', 't1']);
    expect(readBackgroundShells(join(tempDir(), 'missing.jsonl'), PROCESS_START)).toEqual([]);
  });

  test('read them for the ticker only while Claude Code says a background command runs', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    addEntry(store, id, { kind: 'progress', title: 'p' }, agent('s1'));
    const projects = join(tempDir(), 'projects');
    write(transcriptPath(projects, 's1', CWD), started);
    const activity = (status: string) =>
      ticketActivity(
        store,
        id,
        's1',
        liveMap({ sessionId: 's1', cwd: CWD, status, startedAt: PROCESS_START }),
        projects,
      );
    expect(activity('shell')?.shells.map((shell) => shell.id)).toEqual(['t0', 't1']);
    expect(activity('busy')?.shells).toEqual([]);
  });
});

// Long before any record of the tests.
const PROCESS_START = '2026-11-13T00:00:00.000Z';

function ids(records: object[]): string[] {
  return readBackgroundShells(transcript(records), PROCESS_START).map((shell) => shell.id);
}

// The result of a command sent to the background: the id of its task.
function backgrounded(toolUseId: string, taskId: string, time: string): object {
  return { ...result(toolUseId, time), toolUseResult: { stdout: '', backgroundTaskId: taskId } };
}

// A notification Claude Code queues for the session.
function queued(text: string, time: string): object {
  return { type: 'queue-operation', operation: 'enqueue', timestamp: at(time), content: text };
}

// The notification of a task over.
function over(taskId: string, status: string): string {
  return notice(`<task-id>${taskId}</task-id>\n<status>${status}</status>`);
}

function notice(inner: string): string {
  return `<task-notification>\n${inner}\n</task-notification>`;
}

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

// What the agent writes between two tools.
function says(text: string, time: string): object {
  const block = { type: 'text', text };
  return { type: 'assistant', timestamp: at(time), message: { role: 'assistant', content: [block] } };
}

function result(id: string, time: string, error = false): object {
  const block = { type: 'tool_result', tool_use_id: id, content: 'ok', is_error: error };
  return { type: 'user', timestamp: at(time), message: { role: 'user', content: [block] } };
}

// What opens a turn: a prompt, or a notification that wakes the session up.
function prompt(time: string): object {
  const turnPosition = { promptIndex: 1, turnIndex: 1 };
  return { type: 'user', timestamp: at(time), turnPosition, message: { role: 'user', content: 'Work on STORM-1' } };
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
