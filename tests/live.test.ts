import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { USER } from '../src/core/context';
import { readLiveSessions } from '../src/core/live';
import { addEntry } from '../src/core/journal';
import { listLiveSessions } from '../src/core/sessions';
import { createTicket, getTicketDetail } from '../src/core/tickets';
import { agent, tempDir, testStore } from './helpers';

function sessionFile(dir: string, pid: number, fields: object): void {
  writeFileSync(join(dir, `${pid}.json`), JSON.stringify({ pid, cwd: '/x', status: 'idle', updatedAt: 1, ...fields }));
}

describe('live sessions', () => {
  test('only keep well-formed files of running processes', () => {
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 'alive', name: 'stoic - glitch' });
    sessionFile(dir, 99_999_999, { sessionId: 'dead' });
    writeFileSync(join(dir, '1.json'), '{not json');
    writeFileSync(join(dir, '2.json'), JSON.stringify({ pid: 'x' }));
    const live = readLiveSessions(dir);
    expect([...live.keys()]).toEqual(['alive']);
    expect(live.get('alive')).toMatchObject({ pid: process.pid, name: 'stoic - glitch', status: 'idle', jobId: null });
    expect(readLiveSessions(join(dir, 'missing')).size).toBe(0);
  });

  test('skip a file whose pid now belongs to a process started at another time', () => {
    const dir = tempDir();
    const ps = Bun.spawnSync(['ps', '-o', 'lstart=', '-p', String(process.pid)], {
      env: { ...process.env, TZ: 'UTC' },
    });
    const started = ps.stdout.toString().trim();
    sessionFile(dir, process.pid, { sessionId: 'same', procStart: started, updatedAt: 2 });
    sessionFile(dir, process.ppid, { sessionId: 'recycled', procStart: 'Thu Jan  1 00:00:00 1970' });
    expect([...readLiveSessions(dir).keys()]).toEqual(['same']);
  });

  test('fill TicketSession.live and list the tickets of each running session', () => {
    const store = testStore();
    const dir = tempDir();
    sessionFile(dir, process.pid, { sessionId: 's1', name: 'stoic - glitch', status: 'busy', jobId: 'job1' });
    const live = readLiveSessions(dir);
    const { id } = createTicket(store, { app: 'stoic', title: 't' }, USER);
    addEntry(store, id, { kind: 'progress', title: 'p' }, agent('s1'));
    addEntry(store, id, { kind: 'progress', title: 'p' }, agent('s2'));
    const sessions = getTicketDetail(store, id, live).sessions;
    expect(sessions.find((session) => session.sessionId === 's1')?.live).toEqual({
      pid: process.pid,
      status: 'busy',
      name: 'stoic - glitch',
      jobId: 'job1',
    });
    expect(sessions.find((session) => session.sessionId === 's2')?.live).toBeNull();
    expect(listLiveSessions(store, live)).toMatchObject([{ sessionId: 's1', ticketIds: [id] }]);
  });
});
