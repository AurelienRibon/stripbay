import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { USER } from '../src/core/context';
import { readConversation, recentConversation, ticketConversation } from '../src/core/conversation';
import { addEntry } from '../src/core/journal';
import { createTicket } from '../src/core/tickets';
import { agent, tempDir, testStore } from './helpers';

const CWD = '/repo/.claude/worktrees/storm-1';

describe('conversation', () => {
  test('keep what was asked, said and done, skip what Claude Code injected', () => {
    const dir = transcript('s1', [
      user(
        { origin: { kind: 'human' } },
        '<command-name>/stripbay</command-name>\n<command-args>Work on STORM-1</command-args>',
      ),
      user({ isMeta: true }, [{ type: 'text', text: 'Base directory for this skill: ...' }]),
      { type: 'attachment', attachment: { type: 'skill_listing', content: '...' } },
      assistant({ type: 'thinking', thinking: '', signature: 'x' }),
      assistant({ type: 'text', text: 'Looking at **the chart**.' }),
      assistant({ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls', description: 'List files' } }),
      assistant({ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: `${CWD}/src/chart.ts` } }),
      user({}, [{ type: 'tool_result', tool_use_id: 't1', content: 'x'.repeat(2500) }]),
      user({}, [{ type: 'tool_result', tool_use_id: 't2', content: 'No such file', is_error: true }]),
      { type: 'api-request', body: '...' },
      user({ origin: { kind: 'task-notification' } }, '<task-notification><summary>Monitor event: "STORM-1"</summary>'),
      attachment({ origin: { kind: 'human' }, prompt: [{ type: 'text', text: 'Also the legend' }] }),
      user({ isSidechain: true, origin: { kind: 'human' } }, 'a subagent prompt'),
      user({ isCompactSummary: true }, 'This session is being continued...'),
      assistant({ type: 'tool_use', id: 't3', name: 'Edit', input: { file_path: `${CWD}/src/chart.ts` } }),
    ]);
    const entries = readConversation('s1', dir);
    expect(entries.map((entry) => entry.kind)).toEqual([
      'prompt',
      'reply',
      'tool',
      'tool',
      'notice',
      'prompt',
      'notice',
      'tool',
    ]);
    expect(entries[0]).toMatchObject({ text: '/stripbay Work on STORM-1', at: '2026-11-13T10:00:00.000Z' });
    expect(entries[2]).toMatchObject({ name: 'Bash', summary: 'List files', input: 'ls', error: false });
    expect(entries[2]?.kind === 'tool' && entries[2].output).toEndWith('\n… 500 more characters');
    expect(entries[3]).toMatchObject({ summary: 'src/chart.ts', output: 'No such file', error: true });
    expect(entries[4]).toMatchObject({ text: 'Monitor event: "STORM-1"' });
    expect(entries[5]).toMatchObject({ text: 'Also the legend' });
    expect(entries[6]).toMatchObject({ text: 'Context compacted' });
    expect(entries[7]).toMatchObject({ name: 'Edit', output: null }); // still running
  });

  test('find the transcript in any folder, survive a half-written line, refuse odd ids', () => {
    const dir = transcript('s2', [assistant({ type: 'text', text: 'Hi' })], 'other-folder');
    writeFileSync(
      join(dir, 'other-folder', 's2.jsonl'),
      `${line(assistant({ type: 'text', text: 'Hi' }))}{"type":"assi`,
    );
    expect(readConversation('s2', dir)).toMatchObject([{ kind: 'reply', text: 'Hi' }]);
    expect(() => readConversation('missing', dir)).toThrow('no transcript');
    expect(() => readConversation('../other-folder/s2', dir)).toThrow('no transcript');
  });

  test('give their last entries from the end of the transcript alone, however long it is', () => {
    const replies = Array.from({ length: 400 }, (_, index) =>
      assistant({ type: 'text', text: `Step ${index} ${'x'.repeat(1000)}` }),
    );
    const call = assistant({ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls', description: 'List' } });
    const dir = transcript('s4', [...replies, call]);
    const recent = recentConversation('s4', 3, dir);
    expect(recent.map((entry) => entry.kind)).toEqual(['reply', 'reply', 'tool']);
    expect(recent[0]).toMatchObject({ text: expect.stringMatching(/^Step 398 /) });
    expect(recent[2]).toMatchObject({ name: 'Bash', summary: 'List' });

    expect(recentConversation('s4', 1000, dir)).toHaveLength(401);
    expect(recentConversation('missing', 3, dir)).toEqual([]);
  });

  test('only open the sessions that worked on the ticket', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    addEntry(store, id, { kind: 'progress', title: 'p' }, agent('s3'));
    const previous = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = join(transcript('s3', [assistant({ type: 'text', text: 'Done' })]), '..');
    try {
      expect(ticketConversation(store, id, 's3')).toMatchObject([{ kind: 'reply', text: 'Done' }]);
      expect(() => ticketConversation(store, id, 'elsewhere')).toThrow(`No session elsewhere worked on ${id}`);
    } finally {
      if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = previous;
    }
  });
});

// A Claude Code `projects` folder holding one transcript.
function transcript(sessionId: string, records: object[], folder = '-repo'): string {
  const dir = join(tempDir(), 'projects');
  mkdirSync(join(dir, folder), { recursive: true });
  writeFileSync(join(dir, folder, `${sessionId}.jsonl`), records.map(line).join(''));
  return dir;
}

function line(record: object): string {
  return `${JSON.stringify({ timestamp: '2026-11-13T10:00:00.000Z', cwd: CWD, ...record })}\n`;
}

function user(fields: object, content: unknown): object {
  return { type: 'user', ...fields, message: { role: 'user', content } };
}

function assistant(block: object): object {
  return { type: 'assistant', message: { role: 'assistant', content: [block] } };
}

function attachment(fields: object): object {
  return { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', ...fields } };
}
