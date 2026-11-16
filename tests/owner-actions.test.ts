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
import { createTicket, getTicket, setStatus, updateTicket } from '../src/core/tickets';
import type { TicketSession, TicketStatus } from '../src/core/types';
import { checkOwnerActions } from '../src/core/owner-actions';
import { agent, fakePrHost, NO_LIVE, runCli, tempDir, testStore, type CliResult } from './helpers';

const AGENT = agent('s1');
const PR = 'https://github.com/acme/stoic/pull/7';

describe('owner actions', () => {
  test('without a cursor, start after the last agent entry: an approval made before listening is reported', () => {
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

describe('docket claim, listening', () => {
  test('prints what the owner did, with attachment paths, and ends once every ticket is closed', async () => {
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

    const result = await listenBriefly(store, [approved, sentBack, waiting]);
    const shotPath = join(store.home, 'artifacts', sentBack, `${comment.id}-shot.png`);
    expect({ ...result, stdout: withoutHints(result.stdout) }).toEqual({
      code: 0,
      stdout: [
        `${approved} approved (review → done)`,
        `${sentBack} sent back (review → todo): Keep the old icon`,
        '    Like on this screenshot.',
        `    artifact: shot.png (image) → ${shotPath}`,
        '',
      ].join('\n'),
      stderr: '',
    });

    updateTicket(store, sentBack, { status: 'dropped' }, USER);
    updateTicket(store, waiting, { status: 'done' }, USER);
    const allClosed = await runCli(store.home, ['claim', approved, sentBack, waiting], { sessionId: 's1' });
    expect(withoutHints(allClosed.stdout)).toBe(
      `${sentBack} dropped\n${waiting} approved (review → done)\nNothing left to listen for: every ticket is closed.\n`,
    );
  }, 30_000);

  test('says nothing while nothing happens, and refuses an unknown ticket before listening', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    const started = Date.now();
    expect(await listenBriefly(store, [id])).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(Date.now() - started).toBeLessThan(5_000);

    const unknown = await runCli(store.home, ['claim', id, 'STOIC-99'], { sessionId: 's1' });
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
    expect((await listenBriefly(store, [silent])).stdout).toBe('');
    commentThenStatus(store, worded, 'Nice work', 'done');
    expect(withoutHints((await listenBriefly(store, [worded])).stdout)).toBe(
      `${worded} approved (review → done): Nice work\n`,
    );

    await syncPrs(store, host, [PR]);
    host.set(PR, { mergeable: 'mergeable' });
    await syncPrs(store, host, [PR]);
    expect((await runCli(store.home, ['claim', silent], { sessionId: 's1' })).stdout).toBe(
      [
        `${silent} approved, PR #7 not merged: conflict (${PR})`,
        '    → Never merge it yourself. Repair it on the branch of the PR and push: Docket retries within a minute.',
        '    → A conflict: merge the default branch in. Only the user can lift it: docket comment it once, keep waiting.',
        `${silent} approved, PR #7 merged (${PR})`,
        '    → Stop its preview. Docket removes the worktree and the branches of a merged PR by itself: leave them.',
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
    setStatus(store, approved, 'done', USER);
    commentThenStatus(store, sentBack, 'Keep the old icon', 'todo');
    addEntry(store, commented, { kind: 'comment', title: 'Also the font' }, USER);
    setStatus(store, dropped, 'dropped', USER);
    const { stdout } = await listenBriefly(store, [approved, sentBack, commented, dropped]);
    expect(stdout.split('\n').slice(0, -1)).toEqual([
      `${approved} approved (review → done)`,
      '    → Accepted. A PR that Docket has to merge comes next, merged or not: wait for it.',
      '    → No such PR: stop its preview. Docket removes the worktree and the branches of a merged PR by itself: remove your worktree only if it never had a PR.',
      `${sentBack} sent back (review → todo): Keep the old icon`,
      `${commented} comment: Also the font`,
      '    → The text is an instruction, and the ticket is yours again, in doing: do it, docket done again.',
      '    → A closed ticket stays closed: docket status <id> doing reopens it. Its PR is merged already: a new branch cut from the up-to-date default branch, docket done opens its PR.',
      '    → Told to merge a PR yourself: gh pr merge <n> --squash --subject "<PR title> (#<n>)" --delete-branch.',
      `${dropped} dropped`,
      '    → Stop working on it and stop its preview. Docket removes the worktree of its closed PR and keeps the branch: remove your worktree only if it never had a PR.',
    ]);
  }, 30_000);

  test('end to end: tells each action as it comes, takes back a ticket handed back, ends when all are closed', async () => {
    const store = testStore();
    const first = inReview(store, 'First');
    const second = inReview(store, 'Second');
    const listening = runCli(store.home, ['claim', first, second], { sessionId: 's1' });
    await Bun.sleep(800);
    expect(session(store, first)).toMatchObject({ listening: true, seenEventId: 0 });

    const words = addEntry(store, first, { kind: 'comment', title: 'One thing' }, USER);
    await Bun.sleep(3500); // printed by now: what follows comes while it is still running
    expect(session(store, first)?.seenEventId).toBeGreaterThanOrEqual(words.id);
    expect(getTicket(store, first).status).toBe('doing');
    expect(getTicket(store, second).status).toBe('review');

    // Like the UI: the comment first, then the status change in a separate request.
    addEntry(store, second, { kind: 'comment', title: 'Keep the old icon' }, USER);
    await Bun.sleep(300);
    updateTicket(store, second, { status: 'todo' }, USER);
    await Bun.sleep(3500);
    expect(getTicket(store, second).status).toBe('doing');

    addEntry(store, first, { kind: 'summary', title: 'Both done' }, AGENT);
    updateTicket(store, first, { status: 'done' }, USER);
    updateTicket(store, second, { status: 'dropped' }, USER);
    const listened = await listening;
    expect({ ...listened, stdout: withoutHints(listened.stdout) }).toEqual({
      code: 0,
      stdout: [
        `${first} comment: One thing`,
        `${second} sent back (review → todo): Keep the old icon`,
        `${first} approved (review → done)`,
        `${second} dropped`,
        'Nothing left to listen for: every ticket is closed.',
        '',
      ].join('\n'),
      stderr: '',
    });
    expect(session(store, first)?.listening).toBe(false);
  }, 30_000);

  test('started again by the same session, repeats nothing of what it printed', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    setStatus(store, id, 'backlog', USER, 'After the release');

    expect((await listenBriefly(store, [id])).stdout).toBe(`${id} status: review → backlog\n    After the release\n`);
    expect(await listenBriefly(store, [id])).toEqual({ code: 0, stdout: '', stderr: '' });
    addEntry(store, id, { kind: 'comment', title: 'Take it back' }, USER);
    expect(withoutHints((await listenBriefly(store, [id])).stdout)).toBe(`${id} comment: Take it back\n`);
  }, 30_000);

  test('prints a ticket new to the session, and leaves one of its own that waits for the owner where it is', async () => {
    const store = testStore();
    const { id: fresh } = createTicket(store, { app: 'stoic', title: 'Fresh' }, USER);
    const own = inReview(store, 'Handed over');

    const taken = await listenBriefly(store, [fresh, own]);
    expect(taken.stdout.split('\n')[0]).toBe(`${fresh} [feature · normal · doing] Fresh`);
    expect(taken.stdout).not.toContain('Handed over');
    expect(getTicket(store, own).status).toBe('review');
    expect((await listenBriefly(store, [fresh])).stdout).toBe('');

    const other = await listenBriefly(store, [own], 's2');
    expect(other.stdout.split('\n')[0]).toBe(`${own} [feature · normal · doing] Handed over`);
  }, 30_000);

  test('the user only takes the ticket: it is printed and nothing listens', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 'Mine' }, USER);
    const claimed = await runCli(store.home, ['claim', id]);
    expect(claimed.stdout.split('\n')[0]).toBe(`${id} [feature · normal · doing] Mine`);
    expect(ticketSessions(store, id, NO_LIVE)).toEqual([]);
  }, 30_000);

  test('a session listening on a ticket holds it, until another one takes it over', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    const listening = runCli(store.home, ['claim', id], { sessionId: 's1' });
    await Bun.sleep(800);

    const refused = await runCli(store.home, ['claim', id], { sessionId: 's2' });
    expect(refused.stderr).toStartWith(`docket: ${id} is held by the running session s1: take another ticket`);
    const logged = await runCli(store.home, ['log', id, 'progress', 'Mine now'], { sessionId: 's2' });
    expect(logged.stderr).toStartWith(`docket: ${id} is held by the running session s1: leave it a note`);

    const forced = await runCli(store.home, ['claim', id, '--force', '--timeout', '0.01'], { sessionId: 's2' });
    expect(forced.code).toBe(0);
    expect(await listening).toEqual({
      code: 0,
      stdout: `${id} taken over by another session: stop working on it, leave it out of your next docket claim.\n`,
      stderr: '',
    });
  }, 30_000);

  test('stops after half an hour with nothing happening, counted over the claims started again in a row', async () => {
    const store = testStore();
    const id = inReview(store, 'Chart');
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    const stretch = (since: string | null, lastSeenAt: string) =>
      store.db.query('UPDATE sessions SET listening_since = ?, last_seen_at = ?').run(since, lastSeenAt);
    store.db.query('UPDATE events SET created_at = ?').run(hoursAgo(3));

    stretch(hoursAgo(3), nowIso()); // interrupted a moment ago: the same stretch goes on
    expect((await runCli(store.home, ['claim', id], { sessionId: 's1' })).stdout).toBe(
      `Nothing happened on ${id} for 30 minutes: listening stops here. ` +
        'Do not start docket claim again until you have work to do on a ticket: the owner resumes you from it.\n',
    );
    expect(store.db.query('SELECT listening_since FROM sessions').get()).toEqual({ listening_since: null });

    stretch(hoursAgo(3), hoursAgo(1)); // interrupted long ago: a new stretch
    expect((await listenBriefly(store, [id])).stdout).toBe('');
    stretch(hoursAgo(0.25), nowIso());
    expect((await listenBriefly(store, [id])).stdout).toBe('');
  }, 30_000);

  test('keeps listening on a ticket in doing, however long nothing is journaled on it', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 'Chart' }, USER);
    claimTicket(store, id, AGENT, NO_LIVE);
    const hoursAgo = new Date(Date.now() - 3 * 3_600_000).toISOString();
    store.db.query('UPDATE events SET created_at = ?').run(hoursAgo);
    store.db.query('UPDATE sessions SET listening_since = ?, last_seen_at = ?').run(hoursAgo, nowIso());
    expect((await listenBriefly(store, [id])).stdout).toBe('');
  }, 30_000);

  test('wait, its former name, says what listens now', async () => {
    const { stdout } = await runCli(tempDir(), ['wait', '--follow', 'STOIC-1']);
    expect(stdout).toBe(
      'docket wait is gone, docket claim listens now: run docket claim <id>... with the Monitor tool instead.\n',
    );
  }, 30_000);
});

// A claim of the session that listens for about a second.
function listenBriefly(store: Store, ids: string[], sessionId = 's1'): Promise<CliResult> {
  return runCli(store.home, ['claim', ...ids, '--timeout', '0.02'], { sessionId });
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
