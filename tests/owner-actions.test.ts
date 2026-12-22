import { describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { listen, LIFE_MS } from '../src/cli/listen';
import { updateApp } from '../src/core/apps';
import type { Attachment } from '../src/core/artifacts';
import { claimedSession, claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, writeTx, type Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { syncPrs } from '../src/core/pr-sync';
import { linkPr } from '../src/core/prs';
import { ticketSessions } from '../src/core/sessions';
import { createTicket, getTicket, getTicketDetail, setStatus, updateTicket } from '../src/core/tickets';
import type { TicketSession, TicketStatus } from '../src/core/types';
import { checkOwnerActions } from '../src/core/owner-actions';
import {
  agent,
  claimHere,
  fakePrHost,
  liveMap,
  NO_LIVE,
  QUICK_LISTENER,
  runCli,
  tempDir,
  testStore,
  until,
} from './helpers';

const AGENT = agent('s1');
const PR = 'https://github.com/acme/storm/pull/7';

describe('owner actions', () => {
  test('without a cursor, start after the last agent entry: an approval made before listening is reported', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart' }, USER);
    claimTicket(store, id, AGENT, NO_LIVE);
    addEntry(store, id, { kind: 'comment', title: 'Read before the summary' }, USER);
    addEntry(store, id, { kind: 'summary', title: 'Fixed' }, AGENT);
    expect(checkOwnerActions(store, [id], null)).toMatchObject({ actions: [], open: [id], unsettled: false });

    updateTicket(store, id, { status: 'done' }, USER);
    expect(checkOwnerActions(store, [id], null)).toMatchObject({
      actions: [{ ticketId: id, kind: 'approved', change: { from: 'review', to: 'done' }, comment: null, note: '' }],
      open: [],
    });
  });

  test('with a cursor, reports only newer owner events, never the agent ones', () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    commentThenStatus(store, id, 'Keep the old icon', 'todo');
    const first = checkOwnerActions(store, [id], null);
    expect(first.actions.map((action) => action.kind)).toEqual(['sent back']);
    expect(checkOwnerActions(store, [id], first.since).actions).toEqual([]);

    claimTicket(store, id, AGENT, NO_LIVE);
    addEntry(store, id, { kind: 'progress', title: 'Icon restored' }, AGENT);
    expect(checkOwnerActions(store, [id], first.since).actions).toEqual([]);
    addEntry(store, id, { kind: 'comment', title: 'Also the font' }, USER);
    const next = checkOwnerActions(store, [id], first.since);
    expect(next.actions.map((action) => [action.kind, action.comment?.title])).toEqual([['comment', 'Also the font']]);
    expect(next.since).toBeGreaterThan(first.since);
  });

  test('reports different outcomes on several tickets, ticket by ticket', () => {
    const store = testStore();
    const approved = inReview(store, 'A');
    const sentBack = inReview(store, 'B');
    const answered = blockedOnQuestion(store, 'C');
    const commented = inReview(store, 'D');
    const dropped = inReview(store, 'E');
    const parked = inReview(store, 'F');
    const untouched = inReview(store, 'G');
    updateTicket(store, approved, { status: 'done' }, USER);
    commentThenStatus(store, sentBack, 'Keep the old icon', 'todo');
    commentThenStatus(store, answered, 'Green', 'todo');
    addEntry(store, commented, { kind: 'comment', title: 'Looks good so far' }, USER);
    updateTicket(store, dropped, { status: 'dropped' }, USER);
    setStatus(store, parked, 'backlog', USER, 'After the release');

    const ids = [approved, sentBack, answered, commented, dropped, parked, untouched];
    const check = checkOwnerActions(store, ids, null);
    expect(check.actions.map(({ ticketId, kind, comment, note }) => [ticketId, kind, comment?.title ?? note])).toEqual([
      [approved, 'approved', ''],
      [sentBack, 'sent back', 'Keep the old icon'],
      [answered, 'answered', 'Green'],
      [commented, 'comment', 'Looks good so far'],
      [dropped, 'dropped', ''],
      [parked, 'status', 'After the release'],
    ]);
    expect(check.open).toEqual([sentBack, answered, commented, parked, untouched]);
  });

  test('a comment on a ticket in review may be half of a send back, and pairs with the status change', () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    addEntry(store, id, { kind: 'comment', title: 'Make it blue' }, USER);
    const half = checkOwnerActions(store, [id], null);
    expect(half).toMatchObject({ actions: [{ kind: 'comment', change: null }], unsettled: true });

    updateTicket(store, id, { status: 'todo' }, USER);
    const whole = checkOwnerActions(store, [id], null);
    expect(whole).toMatchObject({
      actions: [{ kind: 'sent back', change: { from: 'review', to: 'todo' }, comment: { title: 'Make it blue' } }],
      unsettled: false,
    });

    addEntry(store, id, { kind: 'comment', title: 'On todo, nothing follows' }, USER);
    expect(checkOwnerActions(store, [id], whole.since).unsettled).toBe(false);
  });
});

describe.concurrent('stripbay claim, listening', () => {
  test('prints what the owner did, with attachment paths, and ends once every ticket is long closed', async () => {
    const store = testStore();
    const approved = inReview(store, 'Approved');
    const sentBack = inReview(store, 'Sent back');
    const waiting = inReview(store, 'Still in review');
    updateTicket(store, approved, { status: 'done' }, USER);
    const shot: Attachment = { type: 'bytes', name: 'shot.png', data: new Uint8Array([1]), caption: '' };
    const comment = addEntry(
      store,
      sentBack,
      { kind: 'comment', title: 'Keep the old icon', body: 'Like on this screenshot.', attachments: [shot] },
      USER,
    );
    updateTicket(store, sentBack, { status: 'todo' }, USER);

    const told = await listenBriefly(store, [approved, sentBack, waiting]);
    const shotPath = join(store.home, 'artifacts', sentBack, `${comment.id}-shot.png`);
    expect(withoutHints(told)).toBe(
      [
        `${approved} approved`,
        `${sentBack} sent back: Keep the old icon`,
        '    Like on this screenshot.',
        `    artifact: shot.png (image) → ${shotPath}`,
        '',
      ].join('\n'),
    );

    updateTicket(store, sentBack, { status: 'dropped' }, USER);
    updateTicket(store, waiting, { status: 'done' }, USER);
    backdateEvents(store);
    const allClosed = await runCli(store.home, ['claim', approved, sentBack, waiting], { sessionId: 's1' });
    expect(allClosed).toMatchObject({ code: 0, stderr: '' });
    expect(withoutHints(allClosed.stdout)).toBe(
      `${sentBack} dropped\n${waiting} approved\nNothing left to listen for: every ticket is closed.\n`,
    );
  }, 30_000);

  test('says nothing while nothing happens, and refuses an unknown ticket before listening', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    const started = Date.now();
    expect(await claimHere(store.home, [id], { timeoutMs: 100 })).toBe('');
    expect(Date.now() - started).toBeLessThan(5_000);

    const unknown = await runCli(store.home, ['claim', id, 'STORM-99'], { sessionId: 's1' });
    expect(unknown).toEqual({ code: 1, stdout: '', stderr: 'stripbay: Ticket STORM-99 not found\n' });
  }, 30_000);

  test('tells an approval once, with what became of the pull request, unless the owner wrote something', async () => {
    const store = testStore();
    const host = fakePrHost();
    host.set(PR, { mergeable: 'conflicting' });
    const silent = inReview(store, 'Approved without a word');
    const worded = inReview(store, 'Approved with a comment');
    for (const id of [silent, worded]) writeTx(store, () => linkPr(store, id, PR, AGENT, nowIso()));

    setStatus(store, silent, 'done', USER);
    expect(await listenBriefly(store, [silent])).toBe('');
    commentThenStatus(store, worded, 'Nice work', 'done');
    expect(withoutHints(await listenBriefly(store, [worded]))).toBe(`${worded} approved: Nice work\n`);

    await syncPrs(store, host, [PR]);
    host.set(PR, { mergeable: 'mergeable' });
    await syncPrs(store, host, [PR]);
    backdateEvents(store);
    expect(await claimHere(store.home, [silent], { timeoutMs: null })).toBe(
      [
        // Merged since: the conflict asks for no repair anymore.
        `${silent} approved, PR #7 not merged: conflict (${PR}) [PR now merged: for information only]`,
        `${silent} approved, PR #7 merged as 9d1e5b7 (${PR})`,
        '    → Stop its preview. Stripbay removes the worktree and the branches of what it merged by itself: leave them.',
        "    → Apply the post-merge steps of the repo's CLAUDE.md, if any. Log nothing: the merge is journaled.",
        'Nothing left to listen for: every ticket is closed.',
        '',
      ].join('\n'),
    );
  }, 30_000);

  test('says what to do about each kind of action, once for the actions of a batch it applies to', async () => {
    const store = testStore();
    const approved = inReview(store, 'A');
    const sentBack = inReview(store, 'B');
    const commented = inReview(store, 'C');
    const dropped = inReview(store, 'D');
    const withWords = inReview(store, 'E');
    const closed = inReview(store, 'F');
    setStatus(store, approved, 'done', USER);
    commentThenStatus(store, sentBack, 'Keep the old icon', 'todo');
    addEntry(store, commented, { kind: 'comment', title: 'Also the font' }, USER);
    setStatus(store, dropped, 'dropped', USER);
    commentThenStatus(store, withWords, 'Deploy it too', 'done');
    setStatus(store, closed, 'done', USER);
    addEntry(store, closed, { kind: 'comment', title: 'Is the server up?' }, USER);
    const stdout = await listenBriefly(store, [approved, sentBack, commented, dropped, withWords, closed]);
    expect(stdout.split('\n').slice(0, -1)).toEqual([
      `${approved} approved`,
      `${sentBack} sent back: Keep the old icon`,
      `${commented} comment: Also the font`,
      '    → The text is an instruction, and the ticket is yours again, in doing: do it, stripbay done again.',
      `${dropped} dropped`,
      '    → Stop working on it and stop its preview. Stripbay removes the worktree of its closed PR and keeps the branch: remove your worktree only if it never had a PR.',
      `${withWords} approved: Deploy it too`,
      ...APPROVED,
      '    → What he wrote with the approval is for you to do next, once that PR is merged.',
      ...MORE_TO_DO,
      `${closed} approved`,
      ...APPROVED,
      `${closed} comment: Is the server up?`,
      '    → The ticket is closed and his words are still for you, once Stripbay has merged its PR if it has not yet.',
      ...MORE_TO_DO,
    ]);
    expect(getTicket(store, closed).status).toBe('done');
  }, 30_000);

  test('tells an approval that leaves the pull request open: nothing to wait for, nothing to merge', async () => {
    const store = testStore();
    const silent = inReview(store, 'A');
    const worded = inReview(store, 'B');
    for (const id of [silent, worded]) writeTx(store, () => linkPr(store, id, PR, AGENT, nowIso()));
    updateTicket(store, silent, { status: 'done', leavePrsOpen: true }, USER);
    addEntry(store, worded, { kind: 'comment', title: 'Mehdi reviews it' }, USER);
    updateTicket(store, worded, { status: 'done', leavePrsOpen: true }, USER);
    expect((await listenBriefly(store, [silent, worded])).split('\n').slice(0, -1)).toEqual([
      `${silent} approved, PR left open`,
      ...LEFT_OPEN,
      `${worded} approved, PR left open: Mehdi reviews it`,
      ...LEFT_OPEN,
      ...MORE_TO_DO,
    ]);
  }, 30_000);

  test('says how to merge a pull request with the words of the owner, in an app merged by hand only', async () => {
    const store = testStore();
    updateApp(store, 'storm', { manualMerge: true });
    const commented = inReview(store, 'A');
    const closed = inReview(store, 'B');
    addEntry(store, commented, { kind: 'comment', title: 'Merge it yourself' }, USER);
    setStatus(store, closed, 'done', USER);
    addEntry(store, closed, { kind: 'comment', title: 'Merge it now' }, USER);
    const stdout = await listenBriefly(store, [commented, closed]);
    expect(stdout.split('\n').filter((line) => line === MERGE_YOURSELF)).toHaveLength(2);
  }, 30_000);

  test('an approval with words to follow up is work for the session listening: told, and the ticket taken', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    addEntry(store, id, { kind: 'comment', title: 'Deploy it' }, USER);
    updateTicket(store, id, { status: 'doing', approve: true }, USER);
    expect(claimedSession(store, id)).toBeNull();

    expect((await listenBriefly(store, [id])).split('\n').slice(0, -1)).toEqual([
      `${id} approved: Deploy it`,
      '    → Accepted, and what he wrote is your next step: the ticket is yours again, in doing. A PR that Stripbay has to merge comes next, merged or not: wait for it before you act on his words.',
      '    → Then do it, and stripbay done <id> with a new summary: the ticket goes back to review, he knows it is over. Code to change: on a new branch cut from the up-to-date default branch, stripbay done opens its PR.',
    ]);
    expect(getTicket(store, id).status).toBe('doing');
    expect(claimedSession(store, id)).toBe('s1');
  }, 30_000);

  test('a send back straight to doing is work for the session listening, a bare move to doing is a status change', async () => {
    const store = testStore();
    const sentBack = inReview(store, 'Chart');
    const moved = inReview(store, 'Legend');
    commentThenStatus(store, sentBack, 'Keep the old icon', 'doing');
    setStatus(store, moved, 'doing', USER);

    expect(withoutHints(await listenBriefly(store, [sentBack, moved]))).toBe(
      `${sentBack} sent back: Keep the old icon\n${moved} status: review → doing\n`,
    );
    expect(claimedSession(store, sentBack)).toBe('s1');
  }, 30_000);

  test('words with a move of a closed ticket to doing are a send back, work for the session listening', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    updateTicket(store, id, { status: 'done' }, USER);
    commentThenStatus(store, id, 'Also the legend', 'doing');

    const check = checkOwnerActions(store, [id], lastEventId(store) - 2);
    expect(check.actions).toMatchObject([{ kind: 'sent back', change: { from: 'done', to: 'doing' } }]);
    expect(withoutHints(await listenBriefly(store, [id]))).toContain(`${id} sent back: Also the legend\n`);
    expect(claimedSession(store, id)).toBe('s1');
  }, 30_000);

  test('keeps listening on an approved ticket for a while, not on a dropped one', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    setStatus(store, id, 'done', USER);
    const listening = claimHere(store.home, [id], { timeoutMs: null });
    await until(() => session(store, id)?.listening === true);

    const words = addEntry(store, id, { kind: 'comment', title: 'Deploy it and check it starts' }, USER);
    await until(() => session(store, id)?.seenEventId === words.id);
    await Bun.sleep(10 * QUICK_LISTENER.pollMs); // a few more polls: still listening, the ticket left as it is
    expect(session(store, id)).toMatchObject({ listening: true, seenEventId: words.id });
    expect(getTicket(store, id).status).toBe('done');

    backdateEvents(store); // nothing more for a while: over
    expect(withoutHints(await listening)).toBe(
      [
        `${id} approved`,
        `${id} comment: Deploy it and check it starts`,
        'Nothing left to listen for: every ticket is closed.',
        '',
      ].join('\n'),
    );

    const dropped = inReview(store, 'Legend');
    setStatus(store, dropped, 'dropped', USER);
    const atOnce = await claimHere(store.home, [dropped], { timeoutMs: null });
    expect(withoutHints(atOnce)).toBe(`${dropped} dropped\nNothing left to listen for: every ticket is closed.\n`);
  }, 30_000);

  test('keeps listening on an approved ticket while its session is in the middle of a turn', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    setStatus(store, id, 'done', USER);
    backdateEvents(store);
    const sessionFile = (fields: object) => {
      mkdirSync(join(store.home, 'sessions'), { recursive: true });
      const file = { pid: process.pid, sessionId: 's1', cwd: '/tmp', ...fields };
      writeFileSync(join(store.home, 'sessions', `${process.pid}.json`), JSON.stringify(file));
    };

    sessionFile({ status: 'busy', updatedAt: Date.now() - 3_600_000 });
    expect(withoutHints(await listenBriefly(store, [id]))).toBe(`${id} approved\n`);
    sessionFile({ status: 'idle', updatedAt: Date.now() });
    expect(await listenBriefly(store, [id])).toBe('');
    // A session whose claim runs has a background command: its turn is over all the same.
    for (const status of ['idle', 'shell']) {
      sessionFile({ status, updatedAt: Date.now() - 3_600_000 });
      expect(await claimHere(store.home, [id], { timeoutMs: null })).toBe(
        'Nothing left to listen for: every ticket is closed.\n',
      );
    }
  }, 30_000);

  test('end to end: tells each action as it comes, takes back a ticket handed back, ends when all are long closed', async () => {
    const store = testStore();
    const first = inReview(store, 'First');
    const second = inReview(store, 'Second');
    const listening = claimHere(store.home, [first, second], { timeoutMs: null });
    await until(() => session(store, first)?.listening === true);
    const lastOfAgent = getTicketDetail(store, first, NO_LIVE).events.findLast((event) => event.author === 'agent');
    expect(session(store, first)).toMatchObject({ listening: true, seenEventId: lastOfAgent?.id }); // kept as told

    const words = addEntry(store, first, { kind: 'comment', title: 'One thing' }, USER);
    await until(() => (session(store, first)?.seenEventId ?? 0) >= words.id); // what follows comes while it runs
    expect(getTicket(store, first).status).toBe('doing');
    expect(getTicket(store, second).status).toBe('review');

    // Like the UI: the comment first, then the status change in a separate request, within the settling time.
    addEntry(store, second, { kind: 'comment', title: 'Keep the old icon' }, USER);
    await Bun.sleep(QUICK_LISTENER.settleMs / 2);
    updateTicket(store, second, { status: 'todo' }, USER);
    await until(() => getTicket(store, second).status === 'doing');

    addEntry(store, first, { kind: 'summary', title: 'Both done' }, AGENT);
    updateTicket(store, first, { status: 'done' }, USER);
    updateTicket(store, second, { status: 'dropped' }, USER);
    await until(() => (session(store, second)?.seenEventId ?? 0) >= lastEventId(store));
    backdateEvents(store);
    expect(withoutHints(await listening)).toBe(
      [
        `${first} comment: One thing`,
        `${second} sent back: Keep the old icon`,
        `${first} approved`,
        `${second} dropped`,
        'Nothing left to listen for: every ticket is closed.',
        '',
      ].join('\n'),
    );
    expect(session(store, first)?.listening).toBe(false);
  }, 30_000);

  test('started again by the same session, repeats nothing of what it printed', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    setStatus(store, id, 'backlog', USER, 'After the release');

    expect(await listenBriefly(store, [id])).toBe(`${id} status: review → backlog\n    After the release\n`);
    expect(await listenBriefly(store, [id])).toBe('');
    addEntry(store, id, { kind: 'comment', title: 'Take it back' }, USER);
    expect(withoutHints(await listenBriefly(store, [id]))).toBe(`${id} comment: Take it back\n`);
  }, 30_000);

  test('prints a ticket new to the session, and leaves one of its own that waits for the owner where it is', async () => {
    const store = testStore();
    const { id: fresh } = createTicket(store, { app: 'storm', title: 'Fresh' }, USER);
    const own = inReview(store, 'Handed over');

    const taken = await listenBriefly(store, [fresh, own]);
    expect(taken.split('\n')[0]).toBe(`# ${fresh} [feature · normal · doing] Fresh`);
    expect(taken).not.toContain('Handed over');
    expect(getTicket(store, own).status).toBe('review');
    expect(await listenBriefly(store, [fresh])).toBe('');

    const other = await listenBriefly(store, [own], 's2');
    expect(other.split('\n')[0]).toBe(`# ${own} [feature · normal · doing] Handed over`);
  }, 30_000);

  test('the user only takes the ticket: it is printed and nothing listens', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Mine' }, USER);
    const claimed = await runCli(store.home, ['claim', id]);
    expect(claimed.stdout.split('\n')[0]).toBe(`# ${id} [feature · normal · doing] Mine`);
    expect(ticketSessions(store, id, NO_LIVE)).toEqual([]);
  }, 30_000);

  test('a session listening on a ticket holds it, until another one takes it over', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    const listening = claimHere(store.home, [id], { timeoutMs: null });
    await until(() => session(store, id)?.listening === true);

    const [refused, logged] = await Promise.all([
      runCli(store.home, ['claim', id], { sessionId: 's2' }),
      runCli(store.home, ['log', id, 'progress', 'Mine now'], { sessionId: 's2' }),
    ]);
    expect(refused.stderr).toStartWith(`stripbay: ${id} is held by the running session s1: take another ticket`);
    expect(logged.stderr).toStartWith(`stripbay: ${id} is held by the running session s1: leave it a note`);

    const forced = await runCli(store.home, ['claim', id, '--force', '--timeout', '0.001'], { sessionId: 's2' });
    expect(forced.code).toBe(0);
    expect(await listening).toBe(
      `${id} taken over by another session: stop working on it, leave it out of your next stripbay claim.\n`,
    );
  }, 30_000);

  test('stops after half an hour with nothing happening, counted over the claims started again in a row', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    store.db.query('UPDATE events SET created_at = ?').run(hoursAgo(3));

    stretch(store, hoursAgo(3), nowIso()); // interrupted a moment ago: the same stretch goes on
    expect(await claimHere(store.home, [id], { timeoutMs: null })).toBe(`${quiet(id)}\n`);
    expect(store.db.query('SELECT listening_since FROM sessions').get()).toEqual({ listening_since: null });

    stretch(store, hoursAgo(3), hoursAgo(1)); // interrupted long ago: a new stretch
    expect(await listenBriefly(store, [id])).toBe('');
  }, 30_000);

  test('stops for good when its time is up after ten minutes with nothing happening', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    store.db.query('UPDATE events SET created_at = ?').run(hoursAgo(3));

    stretch(store, hoursAgo(0.1), nowIso());
    expect(await listenBriefly(store, [id])).toBe('');
    expect(store.db.query('SELECT listening_since FROM sessions').get()).not.toEqual({ listening_since: null });

    stretch(store, hoursAgo(0.25), nowIso());
    expect(await listenBriefly(store, [id])).toBe(`${quiet(id)}\n`);
    expect(store.db.query('SELECT listening_since FROM sessions').get()).toEqual({ listening_since: null });
  }, 30_000);

  test('says to start it again when its own time is up with work going on, and nothing with a timeout', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart' }, USER);
    claimTicket(store, id, AGENT, NO_LIVE);
    const listening = { since: nowIso(), heard: checkOwnerActions(store, [id], null, 's1') };
    const listener = { ...QUICK_LISTENER, lifeMs: 50, say: async () => {}, liveSessions: () => NO_LIVE };
    expect(await listen(store, [id], AGENT, { ...listening, timeoutMs: null }, listener)).toBe(
      `Not over: start stripbay claim ${id} again with the Monitor tool, without commenting. Nothing is repeated.`,
    );
    expect(await listen(store, [id], AGENT, { ...listening, timeoutMs: 50 }, listener)).toBeUndefined();
    expect(LIFE_MS).toBeLessThan(30 * 60_000);
  });

  test('when its time is up on a ticket in doing that nothing happened on, a session that sits is told to ask', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart' }, USER);
    const other = createTicket(store, { app: 'storm', title: 'Legend' }, USER).id;
    claimTicket(store, id, AGENT, NO_LIVE);
    claimTicket(store, other, AGENT, NO_LIVE);
    store.db.query('UPDATE events SET created_at = ?').run(hoursAgo(1));
    const listening = { since: nowIso(), heard: checkOwnerActions(store, [id, other], null, 's1'), timeoutMs: null };
    const quick = { ...QUICK_LISTENER, lifeMs: 50, say: async () => {} };
    const again = `Not over: start stripbay claim ${id} ${other} again with the Monitor tool, without commenting. Nothing is repeated.`;
    const sits = { ...quick, liveSessions: () => liveMap({ sessionId: 's1', status: 'shell' }) };
    const works = { ...quick, liveSessions: () => liveMap({ sessionId: 's1', status: 'busy' }) };

    const journaling = listen(store, [id, other], AGENT, listening, sits);
    await Bun.sleep(10);
    addEntry(store, other, { kind: 'progress', title: 'Legend moved' }, AGENT);
    expect(await journaling).toBe(
      `Your turn is over and nothing happened on ${id}, in doing, during this claim. Waiting for the owner? Ask ` +
        `him with stripbay blocked first, even in a terminal: he may not be watching it.\n${again}`,
    );
    expect(await listen(store, [id, other], AGENT, listening, works)).toBe(again);
  });

  test('keeps listening on a ticket in doing, however long nothing is journaled on it', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart' }, USER);
    claimTicket(store, id, AGENT, NO_LIVE);
    const hoursAgo = new Date(Date.now() - 3 * 3_600_000).toISOString();
    store.db.query('UPDATE events SET created_at = ?').run(hoursAgo);
    store.db.query('UPDATE sessions SET listening_since = ?, last_seen_at = ?').run(hoursAgo, nowIso());
    expect(await listenBriefly(store, [id])).toBe('');
  }, 30_000);

  test('wait, its former name, says what listens now', async () => {
    const { stdout } = await runCli(tempDir(), ['wait', '--follow', 'STORM-1']);
    expect(stdout).toBe(
      'stripbay wait is gone, stripbay claim listens now: run stripbay claim <id>... with the Monitor tool instead.\n',
    );
  }, 30_000);
});

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

// The stretch of listening every session is in: since when, and when its claim was last seen.
function stretch(store: Store, since: string | null, lastSeenAt: string): void {
  store.db.query('UPDATE sessions SET listening_since = ?, last_seen_at = ?').run(since, lastSeenAt);
}

function quiet(id: string): string {
  return (
    `Nothing happens on ${id}, waiting for the owner: listening stops here. ` +
    'Do not start stripbay claim again until you have work to do on a ticket: the owner resumes you from it.'
  );
}

// A claim of the session that tells what it heard so far, and stops there.
function listenBriefly(store: Store, ids: string[], sessionId = 's1'): Promise<string> {
  return claimHere(store.home, ids, { sessionId });
}

function session(store: Store, ticketId: string): TicketSession | undefined {
  return ticketSessions(store, ticketId, NO_LIVE)[0];
}

// What the owner did, without the lines that tell the agent what to do about it.
function withoutHints(stdout: string): string {
  return stdout
    .split('\n')
    .filter((line) => !line.startsWith('    → '))
    .join('\n');
}

// A ticket an agent claimed and handed over for review.
function inReview(store: Store, title: string): string {
  const { id } = createTicket(store, { app: 'storm', title }, USER);
  claimTicket(store, id, AGENT, NO_LIVE);
  addEntry(store, id, { kind: 'summary', title: 'Done' }, AGENT);
  return id;
}

// A ticket an agent claimed, then asked the owner about.
function blockedOnQuestion(store: Store, title: string): string {
  const { id } = createTicket(store, { app: 'storm', title }, USER);
  claimTicket(store, id, AGENT, NO_LIVE);
  addEntry(store, id, { kind: 'question', title: 'Blue or green?' }, AGENT);
  return id;
}

// What the UI writes for Send back and Answer: the comment, then the status change.
function commentThenStatus(store: Store, id: string, text: string, status: TicketStatus): void {
  addEntry(store, id, { kind: 'comment', title: text }, USER);
  updateTicket(store, id, { status }, USER);
}

// As if everything on the tickets happened an hour ago.
function backdateEvents(store: Store): void {
  store.db.run('UPDATE events SET created_at = ?', [new Date(Date.now() - 3_600_000).toISOString()]);
}

const MERGE_YOURSELF =
  '    → Told to merge a PR yourself: gh pr merge <n> --squash --subject "<PR title> (#<n>)" --delete-branch. ' +
  'On GitLab: glab mr merge <n> --squash --squash-message "<PR title> (!<n>)" --remove-source-branch --yes.';
const APPROVED = [
  '    → Accepted. A PR that Stripbay has to merge comes next, merged or not: wait for it.',
  '    → No such PR: stop its preview. Stripbay removes the worktree and the branches of what it merged by itself: remove your worktree only if it never had a PR.',
];
const LEFT_OPEN = [
  '    → Accepted without its PR: it stays open for others to take on, Stripbay does not merge it and neither do you.',
  '    → Stop its preview, leave the worktree and the branches: the PR still needs them.',
];
const MORE_TO_DO = [
  '    → He asks for anything (a deploy, a check, a message to draft, a folder to open, an answer): stripbay status <id> doing before you start, do it, then stripbay done <id> with a new summary, so he knows it is over. Code to change: on a new branch cut from the up-to-date default branch, stripbay done opens its PR.',
  '    → He asks for nothing (thanks, goodbye, a fact to note): leave the ticket as it is.',
];

function lastEventId(store: Store): number {
  return store.db.query<{ id: number }, []>('SELECT max(id) AS id FROM events').get()?.id ?? 0;
}
