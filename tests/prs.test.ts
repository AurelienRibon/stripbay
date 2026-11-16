import { describe, expect, test } from 'bun:test';
import { createApp, listAppsWithCounts, updateApp } from '../src/core/apps';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, writeTx, type Store } from '../src/core/db';
import { listJournal } from '../src/core/docket-journal';
import { addEntry } from '../src/core/journal';
import { mergeVerdict, parsePrUrl } from '../src/core/pr-rules';
import { closePr, syncPrs } from '../src/core/pr-sync';
import { linkPr, prsToClose, prsToWatch, ticketPrs } from '../src/core/prs';
import { createTicket, deleteTicket, getTicketDetail, listTickets, setStatus } from '../src/core/tickets';
import type { PrFeedback, PrVerdict } from '../src/core/types';
import { checkOwnerActions } from '../src/core/owner-actions';
import { agent, fakePrHost, NO_LIVE, runCli, testStore, type FakePrHost } from './helpers';

const AGENT = agent('s1');
const PR_1 = 'https://github.com/acme/stoic/pull/1';
const PR_2 = 'https://github.com/acme/stoic/pull/2';

describe('pull request URLs', () => {
  test('are reduced to the pull request itself, anything else is refused', () => {
    expect(parsePrUrl(`${PR_1}/files?diff=split#top`)).toEqual({
      url: PR_1,
      host: 'github.com',
      repo: 'acme/stoic',
      number: 1,
    });
    for (const url of ['nope', 'https://github.com/acme/stoic', 'https://github.com/acme/stoic/issues/1', `${PR_1}x`]) {
      expect(parsePrUrl(url)).toBeNull();
    }
    const store = testStore();
    const id = inReview(store, 'Chart');
    expect(() => link(store, id, 'https://github.com/acme/stoic/issues/1')).toThrow('Invalid PR URL');
  });

  test('name one pull request however they are typed, so two tickets share it', () => {
    expect(parsePrUrl('HTTP://www.GitHub.com/Acme/Stoic/pull/001')?.url).toBe(PR_1);
    const store = testStore();
    const first = inReview(store, 'Chart', PR_1);
    const second = inReview(store, 'Legend');
    link(store, second, 'http://GitHub.com/ACME/stoic/pull/1/files');
    expect(ticketPrs(store, first)[0]?.links.map((link) => link.ticketId)).toEqual([first, second]);
    expect(store.db.query('SELECT url FROM pull_requests').all()).toEqual([{ url: PR_1 }]);
  });
});

describe('merge verdict', () => {
  test('never forces: a draft, a conflict, a red CI or requested changes block, a running CI waits', () => {
    const ready = { state: 'open', checks: 'passing', mergeable: 'mergeable', review: 'none' } as const;
    expect(mergeVerdict(ready)).toEqual({ action: 'merge' });
    expect(mergeVerdict({ ...ready, review: 'review_required' })).toEqual({ action: 'merge' });
    expect(mergeVerdict({ ...ready, review: 'changes_requested' })).toEqual({
      action: 'blocked',
      why: 'changes requested',
    });
    expect(mergeVerdict({ ...ready, checks: 'none' })).toEqual({ action: 'merge' });
    expect(mergeVerdict({ ...ready, state: 'draft' })).toEqual({ action: 'blocked', why: 'draft' });
    expect(mergeVerdict({ ...ready, mergeable: 'conflicting' })).toEqual({ action: 'blocked', why: 'conflict' });
    expect(mergeVerdict({ ...ready, checks: 'failing' })).toEqual({ action: 'blocked', why: 'CI failed' });
    expect(mergeVerdict({ ...ready, checks: 'pending' }).action).toBe('wait');
    expect(mergeVerdict({ ...ready, mergeable: 'unknown' }).action).toBe('wait');
    expect(mergeVerdict({ ...ready, state: 'merged' })).toEqual({ action: 'none' });
    expect(mergeVerdict({ ...ready, state: 'closed' })).toEqual({ action: 'none' });
  });
});

describe('approving a ticket', () => {
  test('merges its two pull requests with one approval, and tells the agent waiting on it', async () => {
    const { store, host } = setup(PR_1, PR_2);
    const id = inReview(store, 'Chart', PR_1, PR_2);
    await sync(store, host);
    expect(host.merges).toEqual([]);
    expect(ticketPrs(store, id).map((pr) => [pr.number, pr.state, pr.title])).toEqual([
      [1, 'open', 'A pull request'],
      [2, 'open', 'A pull request'],
    ]);

    setStatus(store, id, 'done', USER);
    // The approval alone is no news: the merge will tell it.
    expect(checkOwnerActions(store, [id], null)).toMatchObject({ actions: [], open: [id] });
    await sync(store, host);
    expect(host.merges.sort()).toEqual([PR_1, PR_2]);
    expect(ticketPrs(store, id).map((pr) => pr.state)).toEqual(['merged', 'merged']);
    expect(prsToWatch(store)).toEqual([]);

    const check = checkOwnerActions(store, [id], null);
    expect(check.actions.map((action) => [action.kind, action.note]).sort()).toEqual([
      ['merged', `PR #1 merged (${PR_1})`],
      ['merged', `PR #2 merged (${PR_2})`],
    ]);
    expect(check.open).toEqual([]);
    const merged = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.title.endsWith('merged'));
    expect(merged.map((event) => [event.kind, event.author])).toEqual([
      ['system', 'docket'],
      ['system', 'docket'],
    ]);
    expect(docketJournal(store).sort()).toEqual([`action prs ${id} PR #1 merged`, `action prs ${id} PR #2 merged`]);
  });

  test('flags a conflicting pull request once, then merges it after the fix', async () => {
    const { store, host } = setup(PR_1);
    host.set(PR_1, { mergeable: 'conflicting' });
    const id = inReview(store, 'Chart', PR_1);
    setStatus(store, id, 'done', USER);
    await sync(store, host);
    await sync(store, host);

    expect(host.merges).toEqual([]);
    expect(ticketPrs(store, id)[0]).toMatchObject({ state: 'open', mergeBlocker: 'conflict' });
    expect(listTickets(store, { mergeBlocked: true }, NO_LIVE).map((ticket) => ticket.id)).toEqual([id]);
    expect(listAppsWithCounts(store)[0]?.unmerged).toBe(1);
    const blocked = checkOwnerActions(store, [id], null);
    expect(blocked.actions.map((action) => [action.kind, action.note])).toEqual([
      ['merge blocked', `PR #1 not merged: conflict (${PR_1})`],
    ]);
    expect(blocked.open).toEqual([id]);

    host.set(PR_1, { mergeable: 'mergeable', head: 'def456' });
    await sync(store, host);
    expect(host.merges).toEqual([PR_1]);
    expect(ticketPrs(store, id)[0]).toMatchObject({ state: 'merged', mergeBlocker: null });
    expect(listTickets(store, { mergeBlocked: true }, NO_LIVE)).toEqual([]);
    const after = checkOwnerActions(store, [id], blocked.since);
    expect(after.actions.map((action) => action.kind)).toEqual(['merged']);
    expect(after.open).toEqual([]);
  });

  test('shows an agent fixing the blocker until it changes, journaled once', async () => {
    const { store, host } = setup(PR_1);
    host.set(PR_1, { mergeable: 'conflicting' });
    const id = inReview(store, 'Chart', PR_1);
    const early = await runCli(store.home, ['fixing', id], { sessionId: AGENT.sessionId });
    expect(early.stderr).toContain('nothing to fix');
    setStatus(store, id, 'done', USER);
    await sync(store, host);
    const blocked = checkOwnerActions(store, [id], null);

    const fixing = await runCli(store.home, ['fixing', id], { sessionId: AGENT.sessionId });
    expect(fixing.stdout).toBe('PR #1 shown as being fixed: conflict\n');
    await runCli(store.home, ['fixing', id], { sessionId: AGENT.sessionId });
    expect(ticketPrs(store, id)[0]?.fixingSince).not.toBeNull();
    const events = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.title.startsWith('Fixing'));
    expect(events.map((event) => [event.kind, event.author, event.title])).toEqual([
      ['system', 'agent', 'Fixing PR #1: conflict'],
    ]);
    expect(checkOwnerActions(store, [id], blocked.since).actions).toEqual([]);
    expect(listTickets(store, { mergeBlocked: true }, NO_LIVE)).toEqual([]);
    expect(listAppsWithCounts(store)[0]?.unmerged).toBe(0);

    host.set(PR_1, { mergeable: 'mergeable', checks: 'failing' });
    await sync(store, host);
    expect(ticketPrs(store, id)[0]).toMatchObject({ mergeBlocker: 'CI failed', fixingSince: null });
    await runCli(store.home, ['fixing', id], { sessionId: AGENT.sessionId });
    host.set(PR_1, { checks: 'passing' });
    await sync(store, host);
    expect(ticketPrs(store, id)[0]).toMatchObject({ state: 'merged', mergeBlocker: null, fixingSince: null });
  });

  test('waits for a running CI, does not force a red one, merges once it is green', async () => {
    const { store, host } = setup(PR_1);
    host.set(PR_1, { checks: 'pending' });
    const id = inReview(store, 'Chart', PR_1);
    setStatus(store, id, 'done', USER);
    await sync(store, host);
    expect(ticketPrs(store, id)[0]).toMatchObject({ state: 'open', checks: 'pending', mergeBlocker: null });

    host.set(PR_1, { checks: 'failing' });
    await sync(store, host);
    expect(ticketPrs(store, id)[0]?.mergeBlocker).toBe('CI failed');
    expect(host.merges).toEqual([]);

    host.set(PR_1, { checks: 'passing' });
    await sync(store, host);
    expect(host.merges).toEqual([PR_1]);
  });

  test('reports why GitHub refused the merge, and retries', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    setStatus(store, id, 'done', USER);
    host.mergeError = 'Pull request is not mergeable: 1 approving review is required\nmore';
    await sync(store, host);
    await sync(store, host);
    expect(ticketPrs(store, id)[0]?.mergeBlocker).toBe('Pull request is not mergeable: 1 approving review is required');
    expect(notMerged(store, id)).toHaveLength(1);
    expect(docketJournal(store)).toEqual([
      `problem prs ${id} PR #1 not merged: Pull request is not mergeable: 1 approving review is required`,
    ]);

    host.mergeError = null;
    await sync(store, host);
    expect(ticketPrs(store, id)[0]).toMatchObject({ state: 'merged', mergeBlocker: null });
  });

  test('does not flag a conflict again while GitHub checks it again', async () => {
    const { store, host } = setup(PR_1);
    host.set(PR_1, { mergeable: 'conflicting' });
    const id = inReview(store, 'Chart', PR_1);
    setStatus(store, id, 'done', USER);
    await sync(store, host);
    host.set(PR_1, { mergeable: 'unknown' });
    await sync(store, host);
    expect(ticketPrs(store, id)[0]?.mergeBlocker).toBe('conflict');
    host.set(PR_1, { mergeable: 'conflicting' });
    await sync(store, host);
    expect(notMerged(store, id)).toHaveLength(1);
  });

  test('a dropped ticket does not hold back the pull request it shares', async () => {
    const { store, host } = setup(PR_1);
    const kept = inReview(store, 'Chart', PR_1);
    const dropped = inReview(store, 'Legend', PR_1);
    setStatus(store, kept, 'done', USER);
    setStatus(store, dropped, 'dropped', USER);
    await sync(store, host);
    expect(host.merges).toEqual([PR_1]);
  });

  test('merges a pull request shared by two tickets only once both are approved', async () => {
    const { store, host } = setup(PR_1);
    const first = inReview(store, 'Chart', PR_1);
    const second = inReview(store, 'Legend', PR_1);
    setStatus(store, first, 'done', USER);
    await sync(store, host);
    expect(host.merges).toEqual([]);
    expect(ticketPrs(store, first)[0]?.links).toEqual([
      { ticketId: first, approved: true },
      { ticketId: second, approved: false },
    ]);
    expect(checkOwnerActions(store, [first], null).open).toEqual([first]);

    setStatus(store, second, 'done', USER);
    await sync(store, host);
    expect(host.merges).toEqual([PR_1]);
    for (const id of [first, second]) {
      expect(checkOwnerActions(store, [id], null).actions.map((action) => action.kind)).toEqual(['merged']);
    }
  });

  test('only the owner approves: an agent setting done, or a pull request linked afterwards, merges nothing', async () => {
    const { store, host } = setup(PR_1, PR_2);
    const byAgent = inReview(store, 'Chart', PR_1);
    setStatus(store, byAgent, 'done', AGENT);
    const late = inReview(store, 'Legend');
    setStatus(store, late, 'done', USER);
    link(store, late, PR_2);
    await sync(store, host, [PR_1, PR_2]);
    expect(host.merges).toEqual([]);
    expect(checkOwnerActions(store, [late], null).open).toEqual([]);
  });

  test('reopening the ticket withdraws the approval and clears what was flagged', async () => {
    const { store, host } = setup(PR_1);
    host.set(PR_1, { state: 'draft' });
    const id = inReview(store, 'Chart', PR_1);
    setStatus(store, id, 'done', USER);
    await sync(store, host);
    expect(ticketPrs(store, id)[0]?.mergeBlocker).toBe('draft');

    setStatus(store, id, 'todo', USER);
    expect(ticketPrs(store, id)[0]).toMatchObject({ mergeBlocker: null, links: [{ ticketId: id, approved: false }] });
    host.set(PR_1, { state: 'open' });
    await sync(store, host);
    expect(host.merges).toEqual([]);
  });
});

describe('dropping a ticket', () => {
  test('closes its open pull requests, branch kept, leaves a merged one alone, and journals it', async () => {
    const { store, host } = setup(PR_1, PR_2);
    host.set(PR_2, { state: 'merged' });
    const id = inReview(store, 'Chart', PR_1, PR_2);
    await sync(store, host);

    await drop(store, host, id);
    expect(host.closes).toEqual([PR_1]);
    expect(ticketPrs(store, id).map((pr) => pr.state)).toEqual(['closed', 'merged']);
    expect(journaled(store, id)).toEqual([['PR #1 closed', PR_1]]);
    expect(checkOwnerActions(store, [id], null).open).toEqual([]);
  });

  test('keeps a pull request open while another ticket still needs it', async () => {
    const { store, host } = setup(PR_1);
    const first = inReview(store, 'Chart', PR_1);
    const second = inReview(store, 'Legend', PR_1);
    await drop(store, host, first);
    expect(host.closes).toEqual([]);
    await drop(store, host, second);
    expect(host.closes).toEqual([PR_1]);
  });

  test('says why GitHub refused to close it, and keeps the state it last read', async () => {
    const { store, host } = setup(PR_1);
    host.closeError = 'HTTP 502: Bad Gateway\nsecond line';
    const id = inReview(store, 'Chart', PR_1);
    await sync(store, host);
    await drop(store, host, id);
    expect(ticketPrs(store, id)[0]?.state).toBe('open');
    expect(journaled(store, id)).toEqual([['PR #1 not closed: HTTP 502: Bad Gateway', PR_1]]);
  });
});

describe('an app merged by hand', () => {
  test('is never merged by Docket, and a merge on GitHub leaves the ticket in review', async () => {
    const { store, host } = setup(PR_1, PR_2);
    createApp(store, { key: 'manual', name: 'Manual', prefix: 'MAN', manualMerge: true });
    const manual = inReview(store, 'Chart', PR_1, 'manual');
    const auto = inReview(store, 'Legend', PR_2);

    host.set(PR_1, { state: 'merged' });
    host.set(PR_2, { state: 'merged' });
    await sync(store, host);
    for (const id of [manual, auto]) {
      const detail = getTicketDetail(store, id, NO_LIVE);
      expect(detail).toMatchObject({ status: 'review', prs: [{ state: 'merged' }] });
      expect(detail.events.filter((event) => event.author === 'docket')).toEqual([]);
    }

    const open = inReview(store, 'Axis', 'https://github.com/acme/stoic/pull/3', 'manual');
    host.set('https://github.com/acme/stoic/pull/3', {});
    setStatus(store, open, 'done', USER);
    await sync(store, host);
    expect(host.merges).toEqual([]);
    expect(checkOwnerActions(store, [open], null)).toMatchObject({ actions: [{ kind: 'approved' }], open: [] });

    // Done was no order to merge: switching the app to automatic merges nothing after the fact.
    updateApp(store, 'manual', { manualMerge: false });
    await sync(store, host, ['https://github.com/acme/stoic/pull/3']);
    expect(host.merges).toEqual([]);
  });

  test('keeps a pull request it shares with an automatic app out of reach, without making agents wait', async () => {
    const { store, host } = setup(PR_1);
    createApp(store, { key: 'manual', name: 'Manual', prefix: 'MAN', manualMerge: true });
    const auto = inReview(store, 'Chart', PR_1);
    inReview(store, 'Legend', PR_1, 'manual');
    setStatus(store, auto, 'done', USER);
    await sync(store, host);
    expect(host.merges).toEqual([]);
    expect(checkOwnerActions(store, [auto], null).open).toEqual([]);
  });
});

describe('what GitHub says of a pull request', () => {
  test('is journaled once: a red CI per commit, each review and comment, never what an agent wrote', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    const feedback = [
      review('R1', 'changes_requested', 'Split   this\nfunction', ['Here', 'And here']),
      review('R2', 'commented', '', ['Claude here 👋 Split in abc123.']),
      review('R3', 'approved', ''),
      review('R4', 'commented', ''),
      comment('C1', 'Any news?'),
      comment('C2', 'Claude here 👋 Soon.'),
    ];
    const failedChecks = [
      { name: 'test', url: 'https://ci/test' },
      { name: 'lint', url: null },
    ];
    host.set(PR_1, { checks: 'failing', failedChecks, feedback });
    await sync(store, host);
    await sync(store, host);
    expect(journaled(store, id)).toEqual([
      ['PR #1: CI failed on abc123: test, lint', 'https://ci/test'],
      ['PR #1: review from ada (changes requested, 2 comments): Split this function', `${PR_1}#R1`],
      ['PR #1: review from ada (approved)', `${PR_1}#R3`],
      ['PR #1: comment from ada: Any news?', `${PR_1}#C1`],
    ]);

    host.set(PR_1, { head: 'def4567890', failedChecks: [{ name: 'lint', url: null }] });
    await sync(store, host);
    host.set(PR_1, { checks: 'passing', failedChecks: [], feedback: [...feedback, comment('C3', 'x'.repeat(200))] });
    await sync(store, host);
    expect(journaled(store, id).slice(4)).toEqual([
      ['PR #1: CI failed on def4567: lint', `${PR_1}/checks`],
      [`PR #1: comment from ada: ${'x'.repeat(139)}…`, `${PR_1}#C3`],
    ]);
  });

  test('shows an agent fixing a red CI until it is not red, or red again on another commit', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    const fixing = () => runCli(store.home, ['fixing', id], { sessionId: AGENT.sessionId });
    const fixingSince = () => ticketPrs(store, id)[0]?.ciFixingSince ?? null;
    host.set(PR_1, { checks: 'failing', failedChecks: [{ name: 'test', url: null }] });
    await sync(store, host);

    expect((await fixing()).stdout).toBe('PR #1 shown as being fixed: CI failed\n');
    await fixing();
    await sync(store, host);
    expect(fixingSince()).not.toBeNull();
    expect(ticketPrs(store, id)[0]?.fixingSince).toBeNull();

    host.set(PR_1, { head: 'def456' });
    await sync(store, host);
    expect(fixingSince()).toBeNull();
    await fixing();
    host.set(PR_1, { head: 'fed789', checks: 'pending', failedChecks: [] });
    await sync(store, host);
    expect(fixingSince()).toBeNull();
    expect((await fixing()).stderr).toContain('nothing to fix');

    const events = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.title.startsWith('Fixing'));
    expect(events.map((event) => [event.author, event.title])).toEqual([
      ['agent', 'Fixing PR #1: CI failed'],
      ['agent', 'Fixing PR #1: CI failed'],
    ]);
  }, 30_000);

  test('reaches the agent through docket claim, with what to do about it said once', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    host.set(PR_1, {
      checks: 'failing',
      failedChecks: [{ name: 'test', url: 'https://ci/test' }],
      feedback: [review('R1', 'commented', 'Looks odd', ['Here']), comment('C1', 'Any news?')],
    });
    await sync(store, host);
    const check = checkOwnerActions(store, [id], null);
    expect(check.actions.map((action) => action.kind)).toEqual(['ci failed', 'feedback', 'feedback']);
    const listening = await runCli(store.home, ['claim', id, '--timeout', '0.01'], { sessionId: AGENT.sessionId });
    expect(listening.stdout).toBe(
      [
        `${id}: PR #1: CI failed on abc123: test (https://ci/test)`,
        '    → Run docket fixing <id>, then read the failed job (gh run view <run> --log-failed), fix the cause on ' +
          'the branch of the PR and push.',
        `${id}: PR #1: review from ada (commented, 1 comment): Looks odd (${PR_1}#R1)`,
        `${id}: PR #1: comment from ada: Any news? (${PR_1}#C1)`,
        '    → Triage it as the pr skill says for reviews: pr.sh threads <n> lists the unresolved threads.',
        '',
      ].join('\n'),
    );
  }, 30_000);
});

describe('reading GitHub', () => {
  test('keeps the last known state when it fails, and says why', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    await sync(store, host);
    host.prs.delete(PR_1);
    await sync(store, host);
    expect(ticketPrs(store, id)[0]).toMatchObject({
      state: 'open',
      refreshError: `no pull requests found for ${PR_1}`,
    });
    await sync(store, host);
    expect(listJournal(store, { limit: 10 })).toMatchObject([
      { kind: 'problem', title: `PR #1 not read: no pull requests found for ${PR_1}`, ticketId: id, count: 2 },
    ]);
    host.set(PR_1, { state: 'closed' });
    await sync(store, host);
    expect(ticketPrs(store, id)[0]).toMatchObject({ state: 'closed', refreshError: null });
  });

  test('watches the pull requests of open tickets, and forgets those of a deleted ticket', async () => {
    const { store, host } = setup(PR_1, PR_2);
    const open = inReview(store, 'Chart', PR_1);
    const closed = inReview(store, 'Legend', PR_2);
    setStatus(store, closed, 'dropped', USER);
    expect(prsToWatch(store)).toEqual([PR_1]);
    await sync(store, host);
    expect(ticketPrs(store, closed)[0]?.state).toBe('unknown');

    deleteTicket(store, open);
    expect(prsToWatch(store)).toEqual([]);
    expect(store.db.query('SELECT url FROM pull_requests').all()).toEqual([{ url: PR_2 }]);
  });
});

// What the server does when the owner drops the ticket from the UI.
async function drop(store: Store, host: FakePrHost, id: string): Promise<void> {
  setStatus(store, id, 'dropped', USER);
  for (const url of prsToClose(store, id)) await closePr(store, host, url);
}

function setup(...urls: string[]): { store: Store; host: FakePrHost } {
  const host = fakePrHost();
  for (const url of urls) host.set(url, {});
  return { store: testStore(), host };
}

// What the server does every minute.
function sync(store: Store, host: FakePrHost, urls: string[] = prsToWatch(store)): Promise<void> {
  return syncPrs(store, host, urls);
}

// A ticket an agent claimed and handed over for review, with its pull requests. A last argument that
// is not a URL is the app.
function inReview(store: Store, title: string, ...rest: string[]): string {
  const urls = rest.filter((value) => value.startsWith('https://'));
  const app = rest.find((value) => !value.startsWith('https://')) ?? 'stoic';
  const { id } = createTicket(store, { app, title }, USER);
  claimTicket(store, id, AGENT, NO_LIVE);
  for (const url of urls) link(store, id, url);
  addEntry(store, id, { kind: 'summary', title: 'Done' }, AGENT);
  return id;
}

function review(id: string, verdict: PrVerdict, body: string, inline: string[] = []): PrFeedback {
  return { id, url: `${PR_1}#${id}`, author: 'ada', verdict, body, inline };
}

function comment(id: string, body: string): PrFeedback {
  return { id, url: `${PR_1}#${id}`, author: 'ada', verdict: null, body, inline: [] };
}

// What Docket journaled on the ticket, with the link of each entry.
function journaled(store: Store, id: string): [string, string][] {
  const events = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.author === 'docket');
  return events.map((event) => [event.title, event.body]);
}

// The "PR #N not merged: <reason>" events Docket journaled on the ticket.
function notMerged(store: Store, id: string): string[] {
  const events = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.author === 'docket');
  return events.map((event) => event.title).filter((title) => title.includes('not merged'));
}

function link(store: Store, id: string, url: string): void {
  writeTx(store, () => linkPr(store, id, url, AGENT, nowIso()));
}

// Docket's own journal, as "kind source ticket title".
function docketJournal(store: Store): string[] {
  return listJournal(store, { limit: 100 }).map(
    (entry) => `${entry.kind} ${entry.source} ${entry.ticketId} ${entry.title}`,
  );
}
