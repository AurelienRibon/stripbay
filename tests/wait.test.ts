import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { Attachment } from '../src/core/artifacts';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, writeTx, type Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { syncPrs } from '../src/core/pr-sync';
import { linkPr } from '../src/core/prs';
import { ticketSessions } from '../src/core/sessions';
import { createTicket, setStatus, updateTicket } from '../src/core/tickets';
import type { TicketStatus } from '../src/core/types';
import { checkOwnerActions } from '../src/core/wait';
import { agent, fakePrHost, NO_LIVE, runCli, testStore } from './helpers';

const AGENT = agent('s1');
const PR = 'https://github.com/acme/stoic/pull/7';

describe('owner actions', () => {
  test('without a cursor, start after the last agent entry: an approval made before the wait is reported', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 'Chart' }, USER);
    claimTicket(store, id, AGENT, NO_LIVE);
    addEntry(store, id, { kind: 'comment', title: 'Read before the summary' }, USER);
    addEntry(store, id, { kind: 'summary', title: 'Fixed' }, AGENT);
    expect(checkOwnerActions(store, [id], null)).toMatchObject({ actions: [], open: [id], unsettled: false });

    updateTicket(store, id, { status: 'done' }, USER);
    expect(checkOwnerActions(store, [id], null)).toMatchObject({
      actions: [{ ticketId: id, kind: 'approved', change: { from: 'review', to: 'done' }, comment: null, note: '' }],
      open: [],
      closed: [],
    });
  });

  test('with --since, reports only newer owner events, never the agent ones', () => {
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

describe('docket wait', () => {
  test('prints the actions with attachment paths, the closed tickets and a relaunch line without them', async () => {
    const store = testStore();
    const closed = inReview(store, 'Closed earlier');
    updateTicket(store, closed, { status: 'done' }, USER);
    const since = lastEventId(store);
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

    const ids = [closed, approved, sentBack, waiting];
    const result = await runCli(store.home, ['wait', ...ids, '--since', String(since)]);
    const shotPath = join(store.home, 'artifacts', sentBack, `${comment.id}-shot.png`);
    expect({ ...result, stdout: withoutHints(result.stdout) }).toEqual({
      code: 0,
      stdout: [
        `${approved} approved (review → done)`,
        `${sentBack} sent back (review → todo): Keep the old icon`,
        '    Like on this screenshot.',
        `    artifact: shot.png (image) → ${shotPath}`,
        `Already closed, nothing new: ${closed} (done)`,
        `Still open: ${sentBack} ${waiting}`,
        `Relaunch: docket wait ${sentBack} ${waiting} --since ${lastEventId(store)}`,
        '',
      ].join('\n'),
      stderr: '',
    });

    const allClosed = await runCli(store.home, ['wait', closed, approved, '--since', String(lastEventId(store))]);
    expect(allClosed.stdout).toBe(
      `Already closed, nothing new: ${closed} (done), ${approved} (done)\n` +
        'Nothing left to wait for: every ticket is closed.\n',
    );
  }, 30_000);

  test('times out with the relaunch line, and refuses an unknown ticket before waiting', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    const started = Date.now();
    const timedOut = await runCli(store.home, ['wait', id, '--timeout', '0.01']);
    expect(timedOut).toEqual({
      code: 0,
      stdout: `No owner action yet.\nRelaunch: docket wait ${id} --since ${lastEventId(store)}\n`,
      stderr: '',
    });
    expect(Date.now() - started).toBeLessThan(5_000);

    const unknown = await runCli(store.home, ['wait', id, 'STOIC-99']);
    expect(unknown).toEqual({ code: 1, stdout: '', stderr: 'docket: Ticket STOIC-99 not found\n' });
  }, 30_000);

  test('tells an approval once, with what became of the pull request, unless the owner wrote something', async () => {
    const store = testStore();
    const host = fakePrHost();
    host.set(PR, { mergeable: 'conflicting' });
    const silent = inReview(store, 'Approved without a word');
    const worded = inReview(store, 'Approved with a comment');
    for (const id of [silent, worded]) writeTx(store, () => linkPr(store, id, PR, AGENT, nowIso()));

    setStatus(store, silent, 'done', USER);
    const quiet = await runCli(store.home, ['wait', silent, '--timeout', '0.01']);
    expect(quiet.stdout).toStartWith('No owner action yet.\n');
    commentThenStatus(store, worded, 'Nice work', 'done');
    const atOnce = await runCli(store.home, ['wait', worded, '--timeout', '0.01']);
    expect(withoutHints(atOnce.stdout)).toStartWith(
      `${worded} approved (review → done): Nice work\nStill open: ${worded}\n`,
    );

    await syncPrs(store, host, [PR]);
    host.set(PR, { mergeable: 'mergeable' });
    await syncPrs(store, host, [PR]);
    expect((await runCli(store.home, ['wait', silent])).stdout).toBe(
      [
        `${silent} approved, PR #7 not merged: conflict (${PR})`,
        '    → Never merge it yourself. Repair it on the branch of the PR and push: Docket retries within a minute.',
        '    → A conflict: merge the default branch in. Only the user can lift it: docket comment it once, keep waiting.',
        `${silent} approved, PR #7 merged (${PR})`,
        '    → Leave the worktree and run pr.sh cleanup <n> from the main checkout (pr skill). Stop its preview.',
        "    → Apply the post-merge steps of the repo's CLAUDE.md, if any. Log nothing: the merge is journaled.",
        'Nothing left to wait for: every ticket is closed.',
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
    setStatus(store, approved, 'done', USER);
    commentThenStatus(store, sentBack, 'Keep the old icon', 'todo');
    addEntry(store, commented, { kind: 'comment', title: 'Also the font' }, USER);
    setStatus(store, dropped, 'dropped', USER);
    const { stdout } = await runCli(store.home, ['wait', approved, sentBack, commented, dropped]);
    expect(stdout.split('\n').slice(0, -3)).toEqual([
      `${approved} approved (review → done)`,
      '    → Accepted. A PR that Docket has to merge comes next, merged or not: wait for it.',
      '    → No such PR: stop its preview, pr.sh cleanup <n> (pr skill) for a PR the user merged, or remove its worktree.',
      `${sentBack} sent back (review → todo): Keep the old icon`,
      `${commented} comment: Also the font`,
      '    → The text is an instruction: docket claim <id>, do it, docket done again.',
      '    → Its PR is merged already: a new branch cut from the up-to-date default branch, and a new PR linked with --pr.',
      '    → Told to merge a PR yourself: gh pr merge <n> --squash --subject "<PR title> (#<n>)" --delete-branch.',
      `${dropped} dropped`,
      '    → Stop working on it: stop its preview, remove the worktree, keep the branch.',
    ]);
  }, 30_000);

  test('end to end: exits soon after the owner acts while it waits, the send back reported whole', async () => {
    const store = testStore();
    const approved = inReview(store, 'Approved');
    const sentBack = inReview(store, 'Sent back');
    const waiting = runCli(store.home, ['wait', approved, sentBack], { sessionId: 's1' });
    await Bun.sleep(800);

    // Like the UI: the comment first, then the status change in a separate request.
    const acted = Date.now();
    addEntry(store, sentBack, { kind: 'comment', title: 'Keep the old icon' }, USER);
    updateTicket(store, approved, { status: 'done' }, USER);
    await Bun.sleep(300);
    updateTicket(store, sentBack, { status: 'todo' }, USER);

    const result = await waiting;
    expect(withoutHints(result.stdout)).toBe(
      [
        `${approved} approved (review → done)`,
        `${sentBack} sent back (review → todo): Keep the old icon`,
        `Still open: ${sentBack}`,
        `Relaunch: docket wait ${sentBack} --since ${lastEventId(store)}`,
        '',
      ].join('\n'),
    );
    expect(result.code).toBe(0);
    expect(Date.now() - acted).toBeLessThan(5_000);
  }, 30_000);

  test('records what it told the session, with --follow or not: the owner sees his words reached it', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    const seen = () => ticketSessions(store, id, NO_LIVE)[0]?.seenEventId;
    expect(seen()).toBe(0);

    const first = addEntry(store, id, { kind: 'comment', title: 'Bigger' }, USER);
    await runCli(store.home, ['wait', id]);
    expect(seen()).toBe(0); // the owner's own wait is nobody's session

    await runCli(store.home, ['wait', id], { sessionId: 's1' });
    expect(seen()).toBeGreaterThanOrEqual(first.id);

    const second = addEntry(store, id, { kind: 'comment', title: 'Bolder' }, USER);
    await runCli(store.home, ['wait', '--follow', id, '--timeout', '0.05'], { sessionId: 's1' });
    expect(seen()).toBeGreaterThanOrEqual(second.id);
  }, 30_000);
});

describe('docket wait --follow', () => {
  test('prints each owner action as it comes, and stops once every ticket is closed', async () => {
    const store = testStore();
    const first = inReview(store, 'First');
    const second = inReview(store, 'Second');
    const following = runCli(store.home, ['wait', '--follow', first, second], { sessionId: 's1' });
    await Bun.sleep(800);

    addEntry(store, first, { kind: 'comment', title: 'One thing' }, USER);
    await Bun.sleep(2500); // printed by now: what follows comes while it is still running
    addEntry(store, first, { kind: 'comment', title: 'And another' }, USER);
    addEntry(store, first, { kind: 'progress', title: 'Both done' }, AGENT); // keeps the approval apart
    updateTicket(store, first, { status: 'done' }, USER);
    updateTicket(store, second, { status: 'dropped' }, USER);

    const followed = await following;
    expect({ ...followed, stdout: withoutHints(followed.stdout) }).toEqual({
      code: 0,
      stdout: [
        `${first} comment: One thing`,
        `${first} comment: And another`,
        `${first} approved (review → done)`,
        `${second} dropped`,
        'Nothing left to wait for: every ticket is closed.',
        '',
      ].join('\n'),
      stderr: '',
    });
  }, 30_000);

  test('started again by the same session, repeats nothing of what it printed', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    setStatus(store, id, 'backlog', USER, 'After the release');
    const follow = (sessionId: string) =>
      runCli(store.home, ['wait', '--follow', id, '--timeout', '0.02'], { sessionId });

    expect((await follow('s1')).stdout).toBe(`${id} status: review → backlog\n    After the release\n`);
    expect(await follow('s1')).toEqual({ code: 0, stdout: '', stderr: '' });
    addEntry(store, id, { kind: 'comment', title: 'Take it back' }, USER);
    expect(withoutHints((await follow('s1')).stdout)).toBe(`${id} comment: Take it back\n`);

    const refused = await runCli(store.home, ['wait', '--follow', '--json', id]);
    expect(refused).toEqual({ code: 1, stdout: '', stderr: 'docket: --follow prints text, not --json\n' });
  }, 30_000);
});

// What the owner did, without the lines that tell the agent what to do about it.
function withoutHints(stdout: string): string {
  return stdout
    .split('\n')
    .filter((line) => !line.startsWith('    → '))
    .join('\n');
}

// A ticket an agent claimed and handed over for review.
function inReview(store: Store, title: string): string {
  const { id } = createTicket(store, { app: 'stoic', title }, USER);
  claimTicket(store, id, AGENT, NO_LIVE);
  addEntry(store, id, { kind: 'summary', title: 'Done' }, AGENT);
  return id;
}

// A ticket an agent claimed, then asked the owner about.
function blockedOnQuestion(store: Store, title: string): string {
  const { id } = createTicket(store, { app: 'stoic', title }, USER);
  claimTicket(store, id, AGENT, NO_LIVE);
  addEntry(store, id, { kind: 'question', title: 'Blue or green?' }, AGENT);
  return id;
}

// What the UI writes for Send back and Answer: the comment, then the status change.
function commentThenStatus(store: Store, id: string, text: string, status: TicketStatus): void {
  addEntry(store, id, { kind: 'comment', title: text }, USER);
  updateTicket(store, id, { status }, USER);
}

function lastEventId(store: Store): number {
  return store.db.query<{ id: number }, []>('SELECT max(id) AS id FROM events').get()?.id ?? 0;
}
