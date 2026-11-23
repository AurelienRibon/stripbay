import { describe, expect, test } from 'bun:test';
import { listAppsWithCounts } from '../src/core/apps';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import type { Store } from '../src/core/db';
import { listEvents } from '../src/core/events';
import { addEntry } from '../src/core/journal';
import { checkOwnerActions } from '../src/core/owner-actions';
import { handleRequest, openRequests } from '../src/core/requests';
import { createTicket, getTicket, listTickets, setStatus } from '../src/core/tickets';
import type { TicketDetail } from '../src/core/types';
import { agent, NO_LIVE, runCli, testStore } from './helpers';

const AGENT = agent('s1');

describe('requests', () => {
  test('call for the owner without moving the ticket, until they are handled', () => {
    const store = testStore();
    const id = claimed(store, 'Replay 2022');
    const request = addEntry(store, id, { kind: 'request', title: 'Delete the old bucket by hand' }, AGENT);

    expect(request).toMatchObject({ kind: 'request', handled: null });
    expect(getTicket(store, id).status).toBe('doing');
    expect(listTickets(store, { requesting: true }, NO_LIVE)).toMatchObject([{ id, openRequests: 1 }]);
    expect(listAppsWithCounts(store, new Map())[0]).toMatchObject({ requests: 1, counts: { doing: 1, blocked: 0 } });

    const handled = handleRequest(store, request.id, USER);
    expect(handled.handled).toMatchObject({ by: 'user' });
    expect(openRequests(store, id)).toEqual([]);
    expect(listTickets(store, { requesting: true }, NO_LIVE)).toEqual([]);
    expect(listTickets(store, {}, NO_LIVE)).toMatchObject([{ id, status: 'doing', openRequests: 0 }]);
    expect(listAppsWithCounts(store, new Map())[0]?.requests).toBe(0);
    expect(listEvents(store, id).at(-1)).toMatchObject({
      kind: 'system',
      author: 'user',
      title: 'Request handled: Delete the old bucket by hand',
    });
  });

  test('are handled once, and only they are', () => {
    const store = testStore();
    const id = claimed(store, 'Replay 2022');
    const problem = addEntry(store, id, { kind: 'problem', title: 'The sandbox refused' }, AGENT);
    const request = addEntry(store, id, { kind: 'request', title: 'Delete the old bucket by hand' }, AGENT);
    handleRequest(store, request.id, USER);

    expect(() => handleRequest(store, problem.id, USER)).toThrow(`e${problem.id} is not a request`);
    expect(() => handleRequest(store, request.id, USER)).toThrow(`Request e${request.id} is handled already`);
    expect(() => handleRequest(store, 99_999, USER)).toThrow('Event e99999 not found');
  });

  test('end with the ticket when it is dropped, and stay open when it is approved', () => {
    const store = testStore();
    const dropped = claimed(store, 'Dropped');
    const approved = claimed(store, 'Approved');
    for (const id of [dropped, approved]) addEntry(store, id, { kind: 'request', title: 'A key' }, AGENT);
    addEntry(store, approved, { kind: 'summary', title: 'Done' }, AGENT);

    setStatus(store, dropped, 'dropped', USER);
    setStatus(store, approved, 'done', USER);

    expect(openRequests(store, dropped)).toEqual([]);
    expect(listEvents(store, dropped).find((event) => event.kind === 'request')?.handled?.by).toBe('user');
    expect(openRequests(store, approved)).toMatchObject([{ title: 'A key' }]);
    expect(listTickets(store, { requesting: true }, NO_LIVE).map((ticket) => ticket.id)).toEqual([approved]);
  });

  test('the owner handling one is an action for the agent, with the words written just before', () => {
    const store = testStore();
    const id = claimed(store, 'Replay 2022');
    const silent = addEntry(store, id, { kind: 'request', title: 'Rotate the key' }, AGENT);
    const worded = addEntry(store, id, { kind: 'request', title: 'Delete the old bucket by hand' }, AGENT);
    const cursor = checkOwnerActions(store, [id], null).since;

    handleRequest(store, silent.id, USER);
    addEntry(store, id, { kind: 'comment', title: 'Deleted', body: '0.83 TB freed.' }, USER);
    handleRequest(store, worded.id, USER);

    expect(checkOwnerActions(store, [id], cursor)).toMatchObject({
      actions: [
        { ticketId: id, kind: 'handled', comment: null, note: 'Rotate the key' },
        { ticketId: id, kind: 'handled', comment: { title: 'Deleted' }, note: 'Delete the old bucket by hand' },
      ],
      unsettled: false,
    });
  });

  test('the agent ending its own is no news to it', () => {
    const store = testStore();
    const id = claimed(store, 'Replay 2022');
    const request = addEntry(store, id, { kind: 'request', title: 'Delete the old bucket by hand' }, AGENT);
    const cursor = checkOwnerActions(store, [id], null).since;

    const handled = handleRequest(store, request.id, AGENT, 'Allowed in the session, deleted');

    expect(handled.handled?.by).toBe('agent');
    expect(checkOwnerActions(store, [id], cursor).actions).toEqual([]);
    expect(listEvents(store, id).at(-1)).toMatchObject({ author: 'agent', body: 'Allowed in the session, deleted' });
  });
});

describe('docket request', () => {
  test('raises the hand, says how to lower it, and lowers it', async () => {
    const store = testStore();
    const id = claimed(store, 'Replay 2022');
    const session = { sessionId: 's1' };

    const raised = await runCli(store.home, ['request', id, 'Delete the old bucket by hand'], session);
    const [request] = openRequests(store, id);
    expect(raised.stdout).toBe(
      `Requested on ${id} (e${request?.id}): the owner is called, the ticket stays yours, carry on.\n` +
        `Once you no longer need him for it: docket request ${id} --close e${request?.id} "<what unblocked you>"\n`,
    );
    expect(getTicket(store, id).status).toBe('doing');
    const shown = (await runCli(store.home, ['show', id])).stdout;
    expect(shown).toContain(`\nopen request: e${request?.id} Delete the old bucket by hand\n`);
    expect(shown).toContain('request, open (agent) Delete the old bucket');

    const wrong = await runCli(store.home, ['request', id, '--close', '99999'], session);
    expect(wrong.stderr).toBe(
      `docket: 99999 is not an open request of ${id}: e${request?.id} "Delete the old bucket by hand"\n`,
    );

    const closed = await runCli(store.home, ['request', id, '--close', `e${request?.id}`, 'Allowed, deleted'], session);
    expect(closed.stdout).toBe(`Request e${request?.id} of ${id} closed\n`);
    expect(openRequests(store, id)).toEqual([]);
    const after = (await runCli(store.home, ['show', id])).stdout;
    expect(after).toContain('request, handled by agent (agent) Delete');
    expect(after).not.toContain('open request:');
    const again = await runCli(store.home, ['request', id, '--close', String(request?.id)], session);
    expect(again.stderr).toBe(`docket: ${request?.id} is not an open request of ${id}: it has none\n`);
  }, 30_000);

  test('the claim tells the agent what the owner handled, and what he says', async () => {
    const store = testStore();
    const id = claimed(store, 'Replay 2022');
    const request = addEntry(store, id, { kind: 'request', title: 'Delete the old bucket by hand' }, AGENT);
    addEntry(store, id, { kind: 'comment', title: 'Deleted', body: '0.83 TB freed.' }, USER);
    handleRequest(store, request.id, USER);

    const { stdout } = await runCli(store.home, ['claim', id, '--timeout', '0.02'], { sessionId: 's1' });

    expect(stdout.split('\n').slice(0, -1)).toEqual([
      `${id} request handled: Delete the old bucket by hand`,
      '    Deleted',
      '    0.83 TB freed.',
      '    → The owner did what you requested, or says why not: take it into account and carry on.',
      '    → It changes work you already handed over: docket status <id> doing, then docket review again.',
    ]);
    expect(getTicket(store, id).status).toBe('doing');
  }, 30_000);

  test('docket ask still blocks the ticket, under its new name docket blocked', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 'Replay 2022' }, USER);

    for (const command of ['ask', 'blocked']) {
      const asked = await runCli(store.home, [command, id, 'Blue or green?'], { sessionId: 's1' });
      expect(asked.stdout).toMatch(/^Asked on STOIC-1 \(e\d+\), the ticket is blocked until the owner answers\n$/);
      expect(getTicket(store, id).status).toBe('blocked');
      setStatus(store, id, 'todo', USER);
    }
    const help = await runCli(store.home, ['help', 'ask']);
    expect(help.stdout).toStartWith('  docket blocked <id> "<question>"');
    const detail: TicketDetail = JSON.parse((await runCli(store.home, ['show', id, '--json'])).stdout);
    expect(detail.events.filter((event) => event.kind === 'question')).toHaveLength(2);
  }, 30_000);

  test('docket done still hands the ticket over, under its new name docket review', async () => {
    const store = testStore();
    const id = claimed(store, 'Replay 2022');

    const done = await runCli(store.home, ['done', id, 'Replayed'], { sessionId: 's1' });
    expect(done.stdout).toStartWith(`${id} handed over for review`);
    expect(getTicket(store, id).status).toBe('review');
    const help = await runCli(store.home, ['help', 'done']);
    expect(help.stdout).toStartWith('  docket review <id> "<one-line summary>"');
  }, 30_000);
});

// The owner may allow a request in the agent's session, where Docket does not see it.
describe('an open request', () => {
  test('is told again, with how to close it, each time the claim starts', async () => {
    const store = testStore();
    const id = claimed(store, 'Replay 2022');
    const request = addEntry(store, id, { kind: 'request', title: 'Delete the old bucket by hand' }, AGENT);
    const session = { sessionId: 's1' };
    const listen = async () => (await runCli(store.home, ['claim', id, '--timeout', '0.02'], session)).stdout;

    const reminder = reminderLines(id, request.id, 'Delete the old bucket by hand');
    expect(await listen()).toBe(`${reminder.join('\n')}\n`);
    expect(await listen()).toBe(`${reminder.join('\n')}\n`);

    await runCli(store.home, ['request', id, '--close', String(request.id), 'Allowed, deleted'], session);
    expect(await listen()).toBe('');
  }, 30_000);

  test('follows each entry of the agent, the request it just made aside', async () => {
    const store = testStore();
    const id = claimed(store, 'Replay 2022');
    const session = { sessionId: 's1' };
    const first = await runCli(store.home, ['request', id, 'Delete the old bucket by hand'], session);
    expect(first.stdout.split('\n')).toHaveLength(3); // what it printed, no reminder of itself
    const [request] = openRequests(store, id);
    const reminder = reminderLines(id, request?.id ?? 0, 'Delete the old bucket by hand');

    const logged = await runCli(store.home, ['log', id, 'progress', 'Bucket deleted'], session);
    expect(logged.stdout.split('\n').slice(1, -1)).toEqual(reminder);
    const second = await runCli(store.home, ['request', id, 'Rotate the key'], session);
    expect(second.stdout.split('\n').slice(2, -1)).toEqual(reminder);
    const [, rotate] = openRequests(store, id);
    const asked = await runCli(store.home, ['blocked', id, 'Blue or green?'], session);
    expect(asked.stdout.split('\n').slice(1, -1)).toEqual([
      ...reminder,
      ...reminderLines(id, rotate?.id ?? 0, 'Rotate the key'),
    ]);

    const byUser = await runCli(store.home, ['log', id, 'decision', 'Green']);
    expect(byUser.stdout).toMatch(/^Logged decision e\d+ on STOIC-1\n$/);
  }, 30_000);

  test('keeps docket review from handing the ticket over, unless the agent keeps it open', async () => {
    const store = testStore();
    const id = claimed(store, 'Replay 2022');
    const request = addEntry(store, id, { kind: 'request', title: 'Delete the old bucket by hand' }, AGENT);
    const session = { sessionId: 's1' };
    const refusal =
      `docket: ${id} still has open request: e${request.id} "Delete the old bucket by hand" ` +
      `(docket request ${id} --close e${request.id} "<what unblocked you>"). Close what the owner allowed in your ` +
      'session or you no longer need, then docket review again. Only he can still do it: --keep-requests-open hands ' +
      'the ticket over with the request open\n';

    for (const force of [[], ['--force']]) {
      const refused = await runCli(store.home, ['review', id, 'Replayed', ...force], session);
      expect(refused).toMatchObject({ code: 1, stderr: refusal });
    }
    expect(getTicket(store, id).status).toBe('doing');

    const kept = await runCli(store.home, ['review', id, 'Replayed', '--keep-requests-open'], session);
    expect(kept.code).toBe(0);
    expect(kept.stdout.split('\n').slice(2, -1)).toEqual(
      reminderLines(id, request.id, 'Delete the old bucket by hand'),
    );
    expect(getTicket(store, id).status).toBe('review');
  }, 30_000);
});

function reminderLines(ticketId: string, requestId: number, title: string): string[] {
  const close = `docket request ${ticketId} --close e${requestId} "<what unblocked you>"`;
  return [
    `${ticketId} open request e${requestId}: ${title}`,
    `    → Allowed in your session, or no longer needed: close it before going on, ${close}`,
  ];
}

// A ticket in doing for the agent.
function claimed(store: Store, title: string): string {
  const { id } = createTicket(store, { app: 'stoic', title }, USER);
  claimTicket(store, id, AGENT, NO_LIVE);
  return id;
}
