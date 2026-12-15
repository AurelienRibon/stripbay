import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { transcriptPath } from '../src/core/transcript-tail';
import { USER } from '../src/core/context';
import { readLiveSessions, type LiveMap } from '../src/core/live';
import { addEntry } from '../src/core/journal';
import { listLiveSessions } from '../src/core/sessions';
import { DEFAULT_EVENTS, formatTicketDetail } from '../src/core/ticket-text';
import { createTicket, getTicketDetail } from '../src/core/tickets';
import { agent, liveMap, tempDir, testStore } from './helpers';

// `config` stands for ~/.claude: session files go to sessions/, transcripts to projects/.
function readLive(config: string): LiveMap {
  return readLiveSessions(join(config, 'sessions'), join(config, 'projects'));
}

function sessionFile(config: string, pid: number, fields: object): void {
  mkdirSync(join(config, 'sessions'), { recursive: true });
  const file = { pid, cwd: '/x', status: 'idle', updatedAt: 1, ...fields };
  writeFileSync(join(config, 'sessions', `${pid}.json`), JSON.stringify(file));
}

function transcript(config: string, cwd: string, sessionId: string, entries: object[]): void {
  const path = transcriptPath(join(config, 'projects'), sessionId, cwd);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
}

function answer(model: string, effort: string | null, fields: object = {}): object {
  return { type: 'assistant', isSidechain: false, effort, message: { model, role: 'assistant' }, ...fields };
}

// An answer with the tokens it was sent, as the API counted them.
function sent(model: string, usage: object): object {
  return answer(model, 'high', { message: { model, role: 'assistant', usage: { output_tokens: 700, ...usage } } });
}

function compaction(metadata: object): object {
  return { type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted', compactMetadata: metadata };
}

// What Claude Code writes when the API fails a turn for good, as an answer of its own.
function apiError(text: string, fields: object = {}): object {
  return {
    type: 'assistant',
    isSidechain: false,
    timestamp: '2026-11-13T09:48:16.521Z',
    message: { model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text }] },
    error: 'authentication_failed',
    isApiErrorMessage: true,
    apiErrorStatus: 403,
    ...fields,
  };
}

describe('live sessions', () => {
  test('only keep well-formed files of running processes', () => {
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 'alive', name: 'storm - glitch' });
    sessionFile(dir, 99_999_999, { sessionId: 'dead' });
    writeFileSync(join(dir, 'sessions', '1.json'), '{not json');
    writeFileSync(join(dir, 'sessions', '2.json'), JSON.stringify({ pid: 'x' }));
    const live = readLive(dir);
    expect([...live.keys()]).toEqual(['alive']);
    expect(live.get('alive')).toMatchObject({
      pid: process.pid,
      name: 'storm - glitch',
      status: 'idle',
      jobId: null,
      setup: null,
    });
    expect(readLive(join(dir, 'missing')).size).toBe(0);
  });

  test('skip a file whose pid now belongs to a process started at another time', () => {
    const dir = tempDir();
    const ps = Bun.spawnSync(['ps', '-o', 'lstart=', '-p', String(process.pid)], {
      env: { ...process.env, TZ: 'UTC' },
    });
    const started = ps.stdout.toString().trim();
    sessionFile(dir, process.pid, { sessionId: 'same', procStart: started, updatedAt: 2 });
    sessionFile(dir, process.ppid, { sessionId: 'recycled', procStart: 'Thu Jan  1 00:00:00 1970' });
    expect([...readLive(dir).keys()]).toEqual(['same']);
  });

  test('fill TicketSession.live and list the tickets of each running session', () => {
    const store = testStore();
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 's1', name: 'storm - glitch', status: 'busy', jobId: 'job1' });
    const live = readLive(dir);
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    addEntry(store, id, { kind: 'progress', title: 'p' }, agent('s1'));
    addEntry(store, id, { kind: 'progress', title: 'p' }, agent('s2'));
    const sessions = getTicketDetail(store, id, live).sessions;
    expect(sessions.find((session) => session.sessionId === 's1')?.live).toEqual({
      pid: process.pid,
      status: 'busy',
      name: 'storm - glitch',
      jobId: 'job1',
      setup: null,
      context: null,
      apiError: null,
    });
    expect(sessions.find((session) => session.sessionId === 's2')?.live).toBeNull();
    expect(listLiveSessions(store, live)).toMatchObject([{ sessionId: 's1', ticketIds: [id] }]);
  });

  test('say in the ticket text that a running session stopped on an API error', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    addEntry(store, id, { kind: 'progress', title: 'p' }, agent('s1'));
    const failed = { message: 'API Error: 500', at: '2026-11-13T09:48:16.521Z' };
    const live = liveMap({ sessionId: 's1', status: 'shell', apiError: failed });
    const text = formatTicketDetail(getTicketDetail(store, id, live), store.home, DEFAULT_EVENTS);
    expect(text).toContain('sessions: s1 (running, shell, stopped on an API error)');
  });

  test('read the model and effort of the last answer of the main conversation', () => {
    const dir = tempDir();
    const cwd = '/Users/me/storm/.claude/worktrees/bay-1';
    sessionFile(dir, process.pid, { sessionId: 's1', cwd });
    transcript(dir, cwd, 's1', [
      answer('claude-opus-5-5', 'xhigh'),
      { type: 'user', message: { role: 'user', content: 'switch' } },
      answer('claude-fable-5-2', 'high'),
      answer('claude-haiku-5-5', 'low', { isSidechain: true }),
      answer('<synthetic>', null),
      { type: 'last-prompt', sessionId: 's1' },
    ]);
    expect(readLive(dir).get('s1')?.setup).toEqual({ model: 'claude-fable-5-2', effort: 'high' });
  });

  test('read the transcript a session resumed from the main checkout goes on writing in its worktree folder', () => {
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 's1', cwd: '/Users/me/storm' });
    transcript(dir, '/Users/me/storm/.claude/worktrees/bay-1', 's1', [
      sent('claude-opus-5-5', { input_tokens: 5, cache_read_input_tokens: 40_000 }),
    ]);
    expect(readLive(dir).get('s1')).toMatchObject({
      setup: { model: 'claude-opus-5-5', effort: 'high' },
      context: 40_005,
    });
  });

  test('find the last answer behind a long tail, and do without effort or transcript', () => {
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 's1' });
    sessionFile(dir, process.ppid, { sessionId: 's2' });
    const longResult = { type: 'user', message: { role: 'user', content: 'x'.repeat(300_000) } };
    transcript(dir, '/x', 's1', [answer('claude-haiku-5-5', null), longResult, longResult]);
    const live = readLive(dir);
    expect(live.get('s1')?.setup).toEqual({ model: 'claude-haiku-5-5', effort: null });
    expect(live.get('s2')?.setup).toBeNull();
  });

  test('count the context of a session as its last answer was sent, the cache included', () => {
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 's1' });
    sessionFile(dir, process.ppid, { sessionId: 's2' });
    transcript(dir, '/x', 's1', [
      sent('claude-opus-5-5', { input_tokens: 9, cache_read_input_tokens: 9_000 }),
      sent('claude-opus-5-5', { input_tokens: 3, cache_creation_input_tokens: 2_000, cache_read_input_tokens: 48_000 }),
      { ...sent('claude-haiku-5-5', { input_tokens: 90_000 }), isSidechain: true },
      sent('<synthetic>', { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }),
      { type: 'user', message: { role: 'user', content: 'mentions "compact_boundary" and "assistant"' } },
    ]);
    transcript(dir, '/x', 's2', [answer('claude-opus-5-5', 'high')]);
    const live = readLive(dir);
    expect(live.get('s1')?.context).toBe(50_003);
    expect(live.get('s2')?.context).toBeNull();
  });

  test('take the size a compaction left, unknown until the next answer when it does not tell', () => {
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 's1' });
    sessionFile(dir, process.ppid, { sessionId: 's2' });
    const before = sent('claude-opus-5-5', { input_tokens: 5, cache_read_input_tokens: 400_000 });
    const summary = { type: 'user', isCompactSummary: true, message: { role: 'user', content: 'Summary' } };
    transcript(dir, '/x', 's1', [before, compaction({ preTokens: 400_005, postTokens: 26_586 }), summary]);
    transcript(dir, '/x', 's2', [before, compaction({ preTokens: 400_005 }), summary]);
    const live = readLive(dir);
    expect(live.get('s1')?.context).toBe(26_586);
    expect(live.get('s2')?.context).toBeNull();
  });

  test('tell the API error the last turn of a session ended on', () => {
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 's1' });
    transcript(dir, '/x', 's1', [
      answer('claude-fable-5-2', 'high'),
      apiError('Please run /login · API Error: 403 Attention Required! | Cloudflare'),
      { type: 'system', subtype: 'turn_duration' },
      { type: 'last-prompt', sessionId: 's1' },
    ]);
    expect(readLive(dir).get('s1')).toMatchObject({
      setup: { model: 'claude-fable-5-2', effort: 'high' },
      apiError: {
        message: 'Please run /login · API Error: 403 Attention Required! | Cloudflare',
        at: '2026-11-13T09:48:16.521Z',
      },
    });
  });

  test('keep the error through a command the owner ran, until the next answer of the model', () => {
    const dir = tempDir();
    const login = { type: 'user', message: { role: 'user', content: '<command-name>/login</command-name>' } };
    sessionFile(dir, process.pid, { sessionId: 's1' });
    sessionFile(dir, process.ppid, { sessionId: 's2' });
    transcript(dir, '/x', 's1', [apiError('API Error: 500'), login]);
    transcript(dir, '/x', 's2', [apiError('API Error: 500'), login, answer('claude-fable-5-2', 'high')]);
    const live = readLive(dir);
    expect(live.get('s1')?.apiError?.message).toBe('API Error: 500');
    expect(live.get('s2')?.apiError).toBeNull();
  });

  test('leave out the error of a session working on a turn, and the one a subagent met', () => {
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 's1', status: 'busy' });
    sessionFile(dir, process.ppid, { sessionId: 's2' });
    transcript(dir, '/x', 's1', [apiError('API Error: 500')]);
    transcript(dir, '/x', 's2', [
      answer('claude-fable-5-2', 'high'),
      apiError('API Error: 500', { isSidechain: true }),
    ]);
    const live = readLive(dir);
    expect(live.get('s1')?.apiError).toBeNull();
    expect(live.get('s2')?.apiError).toBeNull();
  });

  test('cut a long error message, and do without a text', () => {
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 's1' });
    sessionFile(dir, process.ppid, { sessionId: 's2' });
    transcript(dir, '/x', 's1', [apiError(`API Error: ${'x'.repeat(500)}`)]);
    transcript(dir, '/x', 's2', [{ ...apiError(''), message: { model: '<synthetic>', content: [] } }]);
    const live = readLive(dir);
    expect(live.get('s1')?.apiError?.message).toHaveLength(201);
    expect(live.get('s2')?.apiError?.message).toBe('API error');
  });
});
