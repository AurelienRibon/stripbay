import { describe, expect, test } from 'bun:test';
import { listAppsWithCounts } from '../src/core/apps';
import { USER } from '../src/core/context';
import { listEvents } from '../src/core/events';
import { checkOwnerActions } from '../src/core/owner-actions';
import { createTicket, getTicket, setStatus } from '../src/core/tickets';
import { WAITING_REASON_MAX } from '../src/core/types';
import { setWaiting, stopWaiting } from '../src/core/waiting';
import { agent, runCli, testStore } from './helpers';

// A ticket of the "storm" app in that status.
function ticketIn(status: 'review' | 'blocked' | 'todo' | 'doing') {
  const store = testStore();
  const { id } = createTicket(store, { app: 'storm', title: 'Ship the chart fix', status }, USER);
  return { store, id };
}

function lastTitles(store: ReturnType<typeof testStore>, id: string, count: number): string[] {
  return listEvents(store, id)
    .slice(-count)
    .map((event) => event.title);
}

describe('waiting on someone else', () => {
  test('sets a ticket in review aside with a reason in one line, its status kept, and journals it', () => {
    const { store, id } = ticketIn('review');
    const ticket = setWaiting(store, id, "  the colleague's review\n of the PR ", USER);
    expect(ticket.status).toBe('review');
    expect(ticket.waiting?.reason).toBe("the colleague's review of the PR");
    expect(lastTitles(store, id, 1)).toEqual(["Waiting: the colleague's review of the PR"]);
  });

  test('changes what it waits for, waiting since the first time, and journals nothing for the same reason', () => {
    const { store, id } = ticketIn('blocked');
    const first = setWaiting(store, id, '', USER);
    expect(first.waiting?.reason).toBe('');
    const changed = setWaiting(store, id, 'AWS support', USER);
    expect(changed.waiting).toEqual({ reason: 'AWS support', since: first.waiting?.since ?? '' });
    setWaiting(store, id, 'AWS support', USER);
    expect(lastTitles(store, id, 2)).toEqual(['Waiting', 'Waiting: AWS support']);
  });

  test('takes it back, journaled, and does nothing for a ticket that does not wait', () => {
    const { store, id } = ticketIn('review');
    stopWaiting(store, id, USER);
    expect(lastTitles(store, id, 1)).toEqual(['Created']);
    setWaiting(store, id, 'Sam', USER);
    expect(stopWaiting(store, id, USER).waiting).toBeNull();
    expect(lastTitles(store, id, 1)).toEqual(['No longer waiting']);
  });

  test('ends with any change of status', () => {
    const { store, id } = ticketIn('review');
    setWaiting(store, id, 'Sam', USER);
    setStatus(store, id, 'blocked', USER);
    expect(getTicket(store, id).waiting).toBeNull();
  });

  test('refuses a ticket that is not in review or blocked, an agent, and a reason longer than a line', () => {
    const doing = ticketIn('todo');
    expect(() => setWaiting(doing.store, doing.id, 'Sam', USER)).toThrow(
      'STORM-1 is in todo: only a ticket in review or blocked waits on someone else',
    );
    const { store, id } = ticketIn('review');
    expect(() => setWaiting(store, id, 'Sam', agent('s1'))).toThrow('Only the owner sets a ticket aside as waiting');
    expect(() => setWaiting(store, id, 'x'.repeat(WAITING_REASON_MAX + 1), USER)).toThrow('one short line');
    setWaiting(store, id, 'Sam', USER);
    expect(() => stopWaiting(store, id, agent('s1'))).toThrow('Only the owner');
    expect(getTicket(store, id).waiting?.reason).toBe('Sam');
  });

  test('counts the tickets waiting in each app apart, among those of their status', () => {
    const { store, id } = ticketIn('review');
    createTicket(store, { app: 'storm', title: 'Another review', status: 'review' }, USER);
    setWaiting(store, id, 'Sam', USER);
    expect(listAppsWithCounts(store, new Map())[0]).toMatchObject({
      counts: { review: 2 },
      waiting: { review: 1, blocked: 0 },
    });
  });

  test('tells the agent listening on the ticket nothing', () => {
    const { store, id } = ticketIn('review');
    const { since } = checkOwnerActions(store, [id], null);
    setWaiting(store, id, 'Sam', USER);
    stopWaiting(store, id, USER);
    expect(checkOwnerActions(store, [id], since).actions).toEqual([]);
  });

  test('is set and taken back with stripbay edit --waiting, shown by list and show', async () => {
    const { store, id } = ticketIn('review');
    const set = await runCli(store.home, ['edit', id, '--waiting', "Sam's review"]);
    expect(set.stdout).toBe("Updated STORM-1: waiting\nSTORM-1 waits on someone else: Sam's review\n");
    expect((await runCli(store.home, ['list'])).stdout).toContain("Ship the chart fix  waiting: Sam's review");
    expect((await runCli(store.home, ['show', id])).stdout).toMatch(
      /waiting since \S+ \S+: Sam's review \(set aside by the owner\)/,
    );
    const back = await runCli(store.home, ['edit', id, '--waiting', 'none']);
    expect(back.stdout).toContain('STORM-1 does not wait anymore: it calls for the owner again');
    const refused = await runCli(store.home, ['edit', id, '--waiting', 'Sam'], { sessionId: 's1' });
    expect(refused.stderr).toContain('Only the owner sets a ticket aside as waiting');
  });
});
