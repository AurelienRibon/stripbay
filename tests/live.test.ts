import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { transcriptPath } from '../src/core/agent-setup';
import { USER } from '../src/core/context';
import { readLiveSessions, type LiveMap } from '../src/core/live';
import { addEntry } from '../src/core/journal';
import { listLiveSessions } from '../src/core/sessions';
import { createTicket, getTicketDetail } from '../src/core/tickets';
import { agent, tempDir, testStore } from './helpers';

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

describe('live sessions', () => {
  test('only keep well-formed files of running processes', () => {
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 'alive', name: 'stoic - glitch' });
    sessionFile(dir, 99_999_999, { sessionId: 'dead' });
    writeFileSync(join(dir, 'sessions', '1.json'), '{not json');
    writeFileSync(join(dir, 'sessions', '2.json'), JSON.stringify({ pid: 'x' }));
    const live = readLive(dir);
    expect([...live.keys()]).toEqual(['alive']);
    expect(live.get('alive')).toMatchObject({
      pid: process.pid,
      name: 'stoic - glitch',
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
    sessionFile(dir, process.pid, { sessionId: 's1', name: 'stoic - glitch', status: 'busy', jobId: 'job1' });
    const live = readLive(dir);
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    addEntry(store, id, { kind: 'progress', title: 'p' }, agent('s1'));
    addEntry(store, id, { kind: 'progress', title: 'p' }, agent('s2'));
    const sessions = getTicketDetail(store, id, live).sessions;
    expect(sessions.find((session) => session.sessionId === 's1')?.live).toEqual({
      pid: process.pid,
      status: 'busy',
      name: 'stoic - glitch',
      jobId: 'job1',
      setup: null,
    });
    expect(sessions.find((session) => session.sessionId === 's2')?.live).toBeNull();
    expect(listLiveSessions(store, live)).toMatchObject([{ sessionId: 's1', ticketIds: [id] }]);
  });

  test('read the model and effort of the last answer of the main conversation', () => {
    const dir = tempDir();
    const cwd = '/Users/me/stoic/.claude/worktrees/dock-1';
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
});
