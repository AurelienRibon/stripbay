import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { createApp, updateApp } from '../src/core/apps';
import { artifactPath, type Attachment } from '../src/core/artifacts';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso } from '../src/core/db';
import { startListening } from '../src/core/listeners';
import { moveTickets } from '../src/core/move';
import { linkPr } from '../src/core/prs';
import { createTicket, deleteTicket, getTicket, getTicketDetail } from '../src/core/tickets';
import { agent, NO_LIVE, runCli, tempDir, testStore } from './helpers';

const PR = 'https://github.com/acme/stoic/pull/7';

describe('moving tickets', () => {
  test('gives them the next ids of the app, with their timeline, PRs, sessions and files', () => {
    const store = withHealth();
    const first = createTicket(store, { app: 'stoic', title: 'a' }, USER, [png('shot.png')]).id;
    const second = createTicket(store, { app: 'stoic', title: 'b' }, USER).id;
    createTicket(store, { app: 'health', title: 'already there' }, USER);
    linkPr(store, first, PR, USER, nowIso());
    claimTicket(store, first, agent('s1'), NO_LIVE);

    const moves = moveTickets(store, 'health', [second, 'stoic-1', first], USER);
    expect(moves).toEqual([
      { from: 'STOIC-2', to: 'HEALTH-2' },
      { from: 'STOIC-1', to: 'HEALTH-3' },
    ]);
    const detail = getTicketDetail(store, 'HEALTH-3', NO_LIVE);
    expect(detail).toMatchObject({ app: 'health', seq: 3, title: 'a', status: 'doing' });
    expect(detail.prs.map((pr) => pr.url)).toEqual([PR]);
    expect(detail.sessions.map((session) => session.sessionId)).toEqual(['s1']);
    expect(detail.events.at(-1)?.title).toBe('Moved from STOIC (STOIC-1)');
    const artifact = detail.events[0]?.artifacts[0];
    expect(artifact && existsSync(artifactPath(store.home, artifact) ?? '')).toBe(true);
    expect(createTicket(store, { app: 'stoic', title: 'c' }, USER).id).toBe('STOIC-3');
  });

  test('keep finding them by every id they had, through moves and renames', () => {
    const store = withHealth();
    const { id } = createTicket(store, { app: 'stoic', title: 'a' }, USER);
    updateApp(store, 'stoic', { prefix: 'ST' });
    moveTickets(store, 'health', [id], USER);
    createApp(store, { key: 'live', name: 'STOIC Live', prefix: 'LIVE' });
    moveTickets(store, 'live', ['HEALTH-1'], USER);
    updateApp(store, 'live', { prefix: 'LV' });

    for (const ref of ['STOIC-1', 'ST-1', 'HEALTH-1', 'LIVE-1']) expect(getTicket(store, ref).id).toBe('LV-1');
    deleteTicket(store, 'LV-1');
    expect(store.db.query('SELECT * FROM former_ids').all()).toEqual([]);
  });

  test('is refused into their own app, or while an agent listens on one of them', () => {
    const store = withHealth();
    const { id } = createTicket(store, { app: 'stoic', title: 'a' }, USER);
    const other = createTicket(store, { app: 'stoic', title: 'b' }, USER).id;
    expect(() => moveTickets(store, 'stoic', [id], USER)).toThrow('STOIC-1 is already in STOIC');

    claimTicket(store, id, agent('s1'), NO_LIVE);
    startListening(store, [id], 's1', process.pid, nowIso());
    expect(() => moveTickets(store, 'health', [other, id], USER)).toThrow('An agent listens on STOIC-1');
    expect(getTicket(store, other).id).toBe('STOIC-2');
  });

  test('from the CLI', async () => {
    const home = tempDir();
    await runCli(home, ['app', 'add', 'stoic', '--name', 'STOIC', '--prefix', 'STOIC']);
    await runCli(home, ['app', 'add', 'health', '--name', 'STOIC Health', '--prefix', 'HEALTH']);
    await runCli(home, ['add', 'stoic', 'Alerts']);
    await runCli(home, ['add', 'stoic', 'Heatmaps']);

    const moved = await runCli(home, ['move', 'health', 'STOIC-2', 'stoic-1']);
    expect(moved.stdout).toBe('Moved STOIC-2 → HEALTH-1\nMoved STOIC-1 → HEALTH-2\n');
    expect((await runCli(home, ['show', 'STOIC-1'])).stdout).toStartWith('HEALTH-2 [feature');
  });
});

function withHealth() {
  const store = testStore();
  createApp(store, { key: 'health', name: 'STOIC Health', prefix: 'HEALTH' });
  return store;
}

function png(name: string): Attachment {
  return { type: 'bytes', name, data: new Uint8Array([137, 80, 78, 71]), caption: '' };
}
