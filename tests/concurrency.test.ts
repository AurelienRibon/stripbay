import { describe, expect, test } from 'bun:test';
import { USER } from '../src/core/context';
import { createTicket, getTicket, listTickets } from '../src/core/tickets';
import { NO_LIVE, runCli, testStore } from './helpers';

describe.concurrent('concurrent CLI processes', () => {
  test('20 parallel adds get 20 distinct sequential ids', async () => {
    const store = testStore();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => runCli(store.home, ['add', 'stoic', `Ticket ${i}`])),
    );
    expect(results.map((result) => result.stderr).filter(Boolean)).toEqual([]);
    const ids = results.map((result) => result.stdout.match(/^Created (STOIC-\d+)/)?.[1]);
    const expected = Array.from({ length: 20 }, (_, i) => `STOIC-${i + 1}`);
    expect(new Set(ids)).toEqual(new Set(expected));
    expect(listTickets(store, {}, NO_LIVE)).toHaveLength(20);
  }, 30_000);

  test('6 parallel next --claim on 3 todo tickets claim each ticket exactly once', async () => {
    const store = testStore();
    const ids = ['a', 'b', 'c'].map((title) => createTicket(store, { app: 'stoic', title }, USER).id);
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        runCli(store.home, ['next', 'stoic', '--claim'], { sessionId: `session-${i}` }),
      ),
    );
    expect(results.every((result) => result.code === 0)).toBe(true);
    const claimed = results.flatMap((result) => result.stdout.match(/^# (STOIC-\d+) \[/)?.[1] ?? []);
    const nothingLeft = results.filter((result) => result.stdout.startsWith('No todo ticket in stoic.'));
    expect(claimed.sort()).toEqual(ids);
    expect(nothingLeft).toHaveLength(3);
    for (const id of ids) expect(getTicket(store, id).status).toBe('doing');
    const claimers = store.db.query<{ n: number }, []>('SELECT count(DISTINCT session_id) AS n FROM sessions').get();
    expect(claimers?.n).toBe(3);
  }, 30_000);
});
