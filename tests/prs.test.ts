import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp, listAppsWithCounts, updateApp } from '../src/core/apps';
import { claimedSession, claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, writeTx, type Store } from '../src/core/db';
import { listJournal } from '../src/core/stripbay-journal';
import { addEntry } from '../src/core/journal';
import { startListening, stopListening } from '../src/core/listeners';
import { mergeVerdict, parsePrUrl } from '../src/core/pr-rules';
import { closePr, syncPrs } from '../src/core/pr-sync';
import { linkPr, prsToClose, prsToWatch, ticketPrs } from '../src/core/prs';
import {
  createTicket,
  deleteTicket,
  getTicket,
  getTicketDetail,
  listTickets,
  setStatus,
  updateTicket,
} from '../src/core/tickets';
import type { PrFeedback, PrThread, PrThreadComment, PrVerdict } from '../src/core/types';
import { checkOwnerActions } from '../src/core/owner-actions';
import { watchChanges } from '../src/server/changes';
import { startPrSync, type PrSync } from '../src/server/prs';
import { agent, claimHere, fakeGh, fakePrHost, NO_LIVE, runCli, testStore, until, type FakePrHost } from './helpers';

const AGENT = agent('s1');
const PR_1 = 'https://github.com/acme/storm/pull/1';
const PR_2 = 'https://github.com/acme/storm/pull/2';

describe('pull request URLs', () => {
  test('are reduced to the pull request itself, anything else is refused', () => {
    expect(parsePrUrl(`${PR_1}/files?diff=split#top`)).toEqual({
      url: PR_1,
      forge: 'github',
      host: 'github.com',
      repo: 'acme/storm',
      number: 1,
    });
    expect(parsePrUrl('https://gitlab.acme.com/Acme/web/storm/-/merge_requests/12/diffs?tab=1#note_3')).toEqual({
      url: 'https://gitlab.acme.com/acme/web/storm/-/merge_requests/12',
      forge: 'gitlab',
      host: 'gitlab.acme.com',
      repo: 'acme/web/storm',
      number: 12,
    });
    expect(parsePrUrl('http://gitlab/acme/storm/-/merge_requests/12')?.url).toBe(
      'http://gitlab/acme/storm/-/merge_requests/12',
    );
    for (const url of ['nope', 'https://github.com/acme/storm', 'https://github.com/acme/storm/issues/1', `${PR_1}x`]) {
      expect(parsePrUrl(url)).toBeNull();
    }
    const store = testStore();
    const id = inReview(store, 'Chart');
    expect(() => link(store, id, 'https://github.com/acme/storm/issues/1')).toThrow('Invalid PR URL');
  });

  test('name one pull request however they are typed, so two tickets share it', () => {
    expect(parsePrUrl('HTTP://www.GitHub.com/Acme/Storm/pull/001')?.url).toBe(PR_1);
    const store = testStore();
    const first = inReview(store, 'Chart', PR_1);
    const second = inReview(store, 'Legend');
    link(store, second, 'http://GitHub.com/ACME/storm/pull/1/files');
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

describe.concurrent('approving a ticket', () => {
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
      ['merged', `PR #1 merged as 9d1e5b7 (${PR_1})`],
      ['merged', `PR #2 merged as 9d1e5b7 (${PR_2})`],
    ]);
    expect(check.open).toEqual([]);
    const merged = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.title.includes(' merged'));
    expect(merged.map((event) => [event.kind, event.author])).toEqual([
      ['system', 'stripbay'],
      ['system', 'stripbay'],
    ]);
    expect(stripbayJournal(store).sort()).toEqual([
      `action prs ${id} PR #1 merged as 9d1e5b7`,
      `action prs ${id} PR #2 merged as 9d1e5b7`,
    ]);
  });

  test('journals its merge without the commit when GitHub cannot be read again', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    setStatus(store, id, 'done', USER);
    const view = host.view;
    host.view = (pr) => (host.merges.length ? Promise.reject(new Error('HTTP 502: Bad Gateway')) : view(pr));
    await sync(store, host);
    expect(ticketPrs(store, id)[0]?.state).toBe('merged');
    expect(journaled(store, id)).toEqual([['PR #1 merged', PR_1]]);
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
    expect(listAppsWithCounts(store, new Map())[0]?.unmerged).toBe(1);
    const blocked = checkOwnerActions(store, [id], null);
    expect(blocked.actions.map((action) => [action.kind, action.note])).toEqual([
      ['merge blocked', `PR #1 not merged: conflict (${PR_1})`],
    ]);
    expect(blocked.open).toEqual([id]);
    expect(stripbayJournal(store)).toEqual([`action prs ${id} PR #1 not merged: conflict`]); // its life, no problem

    host.set(PR_1, { mergeable: 'mergeable', head: 'def456' });
    await sync(store, host);
    expect(host.merges).toEqual([PR_1]);
    expect(ticketPrs(store, id)[0]).toMatchObject({ state: 'merged', mergeBlocker: null });
    expect(listTickets(store, { mergeBlocked: true }, NO_LIVE)).toEqual([]);
    const after = checkOwnerActions(store, [id], blocked.since);
    expect(after.actions.map((action) => action.kind)).toEqual(['merged']);
    expect(after.open).toEqual([]);
  });

  test('shows the agent fixing the blocker once its claim told it, until the blocker changes', async () => {
    const { store, host } = setup(PR_1);
    host.set(PR_1, { mergeable: 'conflicting' });
    const id = inReview(store, 'Chart', PR_1);
    setStatus(store, id, 'done', USER);
    await sync(store, host);
    expect(ticketPrs(store, id)[0]).toMatchObject({ mergeBlocker: 'conflict', fixingSince: null });
    expect(listTickets(store, { mergeBlocked: true }, NO_LIVE).map((ticket) => ticket.id)).toEqual([id]);

    await listen(store, id);
    await listen(store, id);
    expect(ticketPrs(store, id)[0]?.fixingSince).not.toBeNull();
    const events = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.title.startsWith('Fixing'));
    expect(events.map((event) => [event.kind, event.author, event.title])).toEqual([
      ['system', 'agent', 'Fixing PR #1: conflict'],
    ]);
    expect(listTickets(store, { mergeBlocked: true }, NO_LIVE)).toEqual([]);
    expect(listAppsWithCounts(store, new Map())[0]?.unmerged).toBe(0);

    host.set(PR_1, { mergeable: 'mergeable', checks: 'failing' });
    await sync(store, host);
    expect(ticketPrs(store, id)[0]).toMatchObject({ mergeBlocker: 'CI failed', fixingSince: null });
    await listen(store, id);
    expect(ticketPrs(store, id)[0]?.fixingSince).not.toBeNull();
    host.set(PR_1, { checks: 'passing' });
    await sync(store, host);
    expect(ticketPrs(store, id)[0]).toMatchObject({ state: 'merged', mergeBlocker: null, fixingSince: null });
  }, 30_000);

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
    expect(stripbayJournal(store)).toEqual([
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

  test('approving it to follow up merges its pull request while its agent moves the ticket, until the owner reopens', async () => {
    const { store, host } = setup(PR_1, PR_2);
    host.set(PR_1, { state: 'draft' });
    const id = inReview(store, 'Chart', PR_1);
    updateTicket(store, id, { status: 'doing', approve: true }, USER);
    expect(getTicket(store, id)).toMatchObject({ status: 'doing', closedAt: null });
    expect(claimedSession(store, id)).toBeNull();
    expect(getTicketDetail(store, id, NO_LIVE).events.at(-1)?.title).toBe('Status: review → doing, approved');

    claimTicket(store, id, AGENT, NO_LIVE);
    addEntry(store, id, { kind: 'summary', title: 'Deployed' }, AGENT);
    expect(ticketPrs(store, id)[0]?.links).toEqual([{ ticketId: id, approved: true }]);
    host.set(PR_1, { state: 'open' });
    await sync(store, host);
    expect(host.merges).toEqual([PR_1]);

    const other = inReview(store, 'Legend', PR_2);
    updateTicket(store, other, { status: 'doing', approve: true }, USER);
    setStatus(store, other, 'todo', USER);
    await sync(store, host);
    expect(host.merges).toEqual([PR_1]);
  });

  test('approve goes with doing only', () => {
    const store = testStore();
    const id = inReview(store, 'Chart', PR_1);
    expect(() => updateTicket(store, id, { status: 'done', approve: true }, USER)).toThrow('approve goes with');
    expect(getTicket(store, id).status).toBe('review');
  });

  test('closing it with its pull requests left open merges none, in either merge mode, and says so', async () => {
    const { store, host } = setup(PR_1, PR_2);
    createApp(store, { key: 'manual', name: 'Manual', prefix: 'MAN', manualMerge: true });
    const auto = inReview(store, 'Chart', PR_1);
    const manual = inReview(store, 'Legend', PR_2, 'manual');
    for (const id of [auto, manual]) updateTicket(store, id, { status: 'done', leavePrsOpen: true }, USER);
    await sync(store, host, [PR_1, PR_2]);
    expect(host.merges).toEqual([]);
    expect(prsToWatch(store)).toEqual([]);
    for (const id of [auto, manual]) {
      expect(getTicketDetail(store, id, NO_LIVE)).toMatchObject({ status: 'done', prs: [{ state: 'open' }] });
      expect(ticketPrs(store, id)[0]?.links).toEqual([{ ticketId: id, approved: false }]);
      expect(getTicketDetail(store, id, NO_LIVE).events.at(-1)?.title).toBe('Status: review → done, PR left open');
      expect(checkOwnerActions(store, [id], null)).toMatchObject({
        actions: [{ kind: 'approved', change: { from: 'review', to: 'done', prsLeftOpen: true } }],
        open: [],
      });
    }
  });

  test('leaving its pull requests open goes with done only, and is not told when none is left open', () => {
    const store = testStore();
    const id = inReview(store, 'Chart', PR_1);
    expect(() => updateTicket(store, id, { status: 'doing', leavePrsOpen: true }, USER)).toThrow('leavePrsOpen goes');
    expect(getTicket(store, id).status).toBe('review');

    const none = inReview(store, 'Legend');
    updateTicket(store, none, { status: 'done', leavePrsOpen: true }, USER);
    expect(getTicketDetail(store, none, NO_LIVE).events.at(-1)?.title).toBe('Status: review → done');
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

describe.concurrent('dropping a ticket', () => {
  test('closes its open pull requests, branch kept, leaves a merged one alone, and journals it', async () => {
    const { store, host } = setup(PR_1, PR_2);
    host.set(PR_2, { state: 'merged' });
    const id = inReview(store, 'Chart', PR_1, PR_2);
    await sync(store, host);

    await drop(store, host, id);
    expect(host.closes).toEqual([PR_1]);
    expect(ticketPrs(store, id).map((pr) => pr.state)).toEqual(['closed', 'merged']);
    expect(journaled(store, id)).toEqual([
      ['PR #2 merged', PR_2],
      ['PR #1 closed', PR_1],
    ]);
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

describe.concurrent('an app merged by hand', () => {
  test('is never merged by Stripbay, and a merge on GitHub is journaled with its commit, ticket left in review', async () => {
    const { store, host } = setup(PR_1, PR_2);
    createApp(store, { key: 'manual', name: 'Manual', prefix: 'MAN', manualMerge: true });
    const manual = inReview(store, 'Chart', PR_1, 'manual');
    const auto = inReview(store, 'Legend', PR_2);

    host.set(PR_1, { state: 'merged', mergeCommit: 'f00dfeed1234' });
    host.set(PR_2, { state: 'merged', mergeCommit: 'beefcafe5678' });
    await sync(store, host);
    await sync(store, host, [PR_1, PR_2]);
    for (const id of [manual, auto]) {
      expect(getTicketDetail(store, id, NO_LIVE)).toMatchObject({ status: 'review', prs: [{ state: 'merged' }] });
    }
    expect(journaled(store, manual)).toEqual([['PR #1 merged as f00dfee', PR_1]]);
    expect(journaled(store, auto)).toEqual([['PR #2 merged as beefcaf', PR_2]]);

    const open = inReview(store, 'Axis', 'https://github.com/acme/storm/pull/3', 'manual');
    host.set('https://github.com/acme/storm/pull/3', {});
    setStatus(store, open, 'done', USER);
    await sync(store, host);
    expect(host.merges).toEqual([]);
    expect(checkOwnerActions(store, [open], null)).toMatchObject({ actions: [{ kind: 'approved' }], open: [] });

    // Done was no order to merge: switching the app to automatic merges nothing after the fact.
    updateApp(store, 'manual', { manualMerge: false });
    await sync(store, host, ['https://github.com/acme/storm/pull/3']);
    expect(host.merges).toEqual([]);
  });

  test('tells the agent following up on the approval of the merge on GitHub, with its commit', async () => {
    const { store, host } = setup(PR_1);
    createApp(store, { key: 'manual', name: 'Manual', prefix: 'MAN', manualMerge: true });
    const id = inReview(store, 'Chart', PR_1, 'manual');
    addEntry(store, id, { kind: 'comment', title: 'Deploy it after the merge' }, USER);
    updateTicket(store, id, { status: 'doing', approve: true }, USER);
    await listen(store, id);

    host.set(PR_1, { state: 'merged', mergeCommit: 'f00dfeed1234' });
    await sync(store, host);
    expect(await listen(store, id)).toBe(
      [
        `${id}: PR #1 merged as f00dfee (${PR_1})`,
        '    → Stop its preview. Stripbay removes the worktree and the branches of what it merged by itself: leave them.',
        "    → Apply the post-merge steps of the repo's CLAUDE.md, if any. Log nothing: the merge is journaled.",
        '',
      ].join('\n'),
    );
  }, 30_000);

  test('reads the pull request of an approved ticket for as long as its agent listens on it', async () => {
    const { store, host } = setup(PR_1);
    createApp(store, { key: 'manual', name: 'Manual', prefix: 'MAN', manualMerge: true });
    const id = inReview(store, 'Chart', PR_1, 'manual');
    setStatus(store, id, 'done', USER);
    expect(prsToWatch(store)).toEqual([]);

    startListening(store, [id], AGENT.sessionId, process.pid, nowIso());
    expect(prsToWatch(store)).toEqual([PR_1]);
    host.set(PR_1, { state: 'merged', mergeCommit: 'f00dfeed1234' });
    await sync(store, host);
    expect(journaled(store, id)).toEqual([['PR #1 merged as f00dfee', PR_1]]);
    expect(prsToWatch(store)).toEqual([]);

    const other = inReview(store, 'Legend', PR_2, 'manual');
    setStatus(store, other, 'done', USER);
    startListening(store, [other], AGENT.sessionId, process.pid, nowIso());
    stopListening(store, AGENT.sessionId, process.pid, true);
    expect(prsToWatch(store)).toEqual([]);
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

describe.concurrent('what GitHub says of a pull request', () => {
  test('is journaled once: a red CI per commit, each review and comment, never what an agent wrote', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    const feedback = [
      review('R1', 'changes_requested', 'Split   this\nfunction'),
      review('R2', 'commented', ''),
      review('R3', 'approved', ''),
      review('R4', 'commented', ''),
      comment('C1', 'Any news?'),
      comment('C2', 'Claude here 👋 Soon.'),
    ];
    const threads = [
      thread('T1', 'src/chart.ts', 12, said('R1', 'Here'), said('R2', 'Claude here 👋 Split in abc123.')),
      thread('T2', 'src/axis.ts', null, said('R1', 'And here')),
    ];
    const failedChecks = [
      { name: 'test', url: 'https://ci/test' },
      { name: 'lint', url: null },
    ];
    host.set(PR_1, { checks: 'failing', failedChecks, feedback, threads });
    await sync(store, host);
    await sync(store, host);
    const [t1 = '', t2 = ''] = getTicketDetail(store, id, NO_LIVE).threads.map((each) => each.ref);
    expect(journaled(store, id)).toEqual([
      ['PR #1: CI failed on abc123: test, lint', 'https://ci/test'],
      [
        'PR #1: review from ada (changes requested, 2 comments): Split this function',
        [
          `${PR_1}#R1`,
          '',
          'Split   this',
          'function',
          '',
          `[${t1}] src/chart.ts:12`,
          '  ada: Here',
          '  ada: Claude here 👋 Split in abc123.',
          '',
          `[${t2}] src/axis.ts`,
          '  ada: And here',
        ].join('\n'),
      ],
      ['PR #1: review from ada (approved)', `${PR_1}#R3`],
      ['PR #1: comment from ada: Any news?', `${PR_1}#C1\n\nAny news?`],
    ]);

    host.set(PR_1, { head: 'def4567890', failedChecks: [{ name: 'lint', url: null }] });
    await sync(store, host);
    const long = `<!-- hidden -->${'x'.repeat(200)}`;
    host.set(PR_1, { checks: 'passing', failedChecks: [], feedback: [...feedback, comment('C3', long)] });
    await sync(store, host);
    expect(journaled(store, id).slice(4)).toEqual([
      ['PR #1: CI failed on def4567: lint', `${PR_1}/checks`],
      [`PR #1: comment from ada: ${'x'.repeat(139)}…`, `${PR_1}#C3\n\n${long}`],
    ]);
  });

  test('attaches the end of the log of the failed checks to the red CI it journals', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    const failedChecks = [
      { name: 'unit / test', url: 'https://ci/test' },
      { name: 'lint', url: null },
    ];
    host.logs.set('unit / test', 'expect(received).toBe(expected)');
    host.set(PR_1, { checks: 'failing', failedChecks });
    await sync(store, host);
    await sync(store, host);
    const [event] = getTicketDetail(store, id, NO_LIVE).events.filter((each) => each.author === 'stripbay');
    expect(event?.artifacts.map((artifact) => [artifact.name, artifact.caption, artifact.kind])).toEqual([
      ['ci-unit-test-abc123.txt', 'End of the log of unit / test', 'file'],
    ]);
    const [log] = event?.artifacts ?? [];
    expect(readFileSync(join(store.home, decodeURIComponent(log?.url ?? '')), 'utf8')).toBe(
      'expect(received).toBe(expected)',
    );
  });

  test('tells a conflict as soon as it appears, once per commit, and leaves it to the merge once approved', async () => {
    const { store, host } = setup(PR_1, PR_2);
    const early = inReview(store, 'Chart', PR_1);
    host.set(PR_1, { mergeable: 'conflicting' });
    await sync(store, host);
    await sync(store, host);
    expect(journaled(store, early)).toEqual([['PR #1: conflict with its base branch', PR_1]]);
    expect(checkOwnerActions(store, [early], null).actions.map((action) => action.kind)).toEqual(['conflict']);
    host.set(PR_1, { head: 'def456' });
    await sync(store, host);
    expect(journaled(store, early)).toHaveLength(2);

    const approved = inReview(store, 'Legend', PR_2);
    setStatus(store, approved, 'done', USER);
    host.set(PR_2, { mergeable: 'conflicting' });
    await sync(store, host);
    expect(journaled(store, approved)).toEqual([['PR #2 not merged: conflict', PR_2]]);
  });

  test('shows the agent fixing a red CI once its claim told it, until it is not red or red on another commit', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    const fixingSince = () => ticketPrs(store, id)[0]?.ciFixingSince ?? null;
    host.set(PR_1, { checks: 'failing', failedChecks: [{ name: 'test', url: null }] });
    await sync(store, host);
    expect(fixingSince()).toBeNull();

    await listen(store, id);
    await sync(store, host);
    expect(fixingSince()).not.toBeNull();
    expect(ticketPrs(store, id)[0]?.fixingSince).toBeNull();

    host.set(PR_1, { head: 'def456' });
    await sync(store, host);
    expect(fixingSince()).toBeNull();
    await listen(store, id);
    expect(fixingSince()).not.toBeNull();
    host.set(PR_1, { head: 'fed789', checks: 'pending', failedChecks: [] });
    await sync(store, host);
    expect(fixingSince()).toBeNull();

    const events = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.title.startsWith('Fixing'));
    expect(events.map((event) => [event.author, event.title])).toEqual([
      ['agent', 'Fixing PR #1: CI failed'],
      ['agent', 'Fixing PR #1: CI failed'],
    ]);
  }, 30_000);

  test('reaches the agent through stripbay claim, whole, with what to do about it said once', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    host.logs.set('test', 'expect(received).toBe(expected)');
    host.set(PR_1, {
      checks: 'failing',
      failedChecks: [{ name: 'test', url: 'https://ci/test' }],
      feedback: [review('R1', 'commented', 'Looks odd'), comment('C1', 'Any news?\nStill red here.')],
      threads: [thread('T1', 'src/chart.ts', 12, said('R1', 'Here'))],
    });
    await sync(store, host);
    const check = checkOwnerActions(store, [id], null);
    expect(check.actions.map((action) => action.kind)).toEqual(['ci failed', 'feedback', 'feedback']);
    const [t1] = getTicketDetail(store, id, NO_LIVE).threads.map((each) => each.ref);
    const log = join(store.home, 'artifacts', id, `${check.actions[0]?.journaled?.id}-ci-test-abc123.txt`);
    expect(await listen(store, id)).toBe(
      [
        `${id} pull requests now:`,
        `    pr: #1 open · CI failing · 1 thread to resolve · ${PR_1}`,
        `        [${t1}] src/chart.ts:12`,
        '          ada: Here',
        '    → A red CI, a conflict, a thread to resolve: yours to handle. Fix on the branch of the PR and push, ' +
          'then stripbay resolve <thread>... "<reply>". stripbay show <id> has the timeline.',
        `${id}: PR #1: CI failed on abc123: test (https://ci/test)`,
        `    artifact: ci-test-abc123.txt (file) "End of the log of test" → ${log}`,
        '    → The end of the log of each failed job is attached. Fix the cause on the branch of the PR and push.',
        '    → A job that only reports another failure: skip it. A flake unrelated to your diff: gh run rerun ' +
          '<run> --failed (glab ci retry <job> on GitLab) once, stripbay blocked if it fails again.',
        `${id}: PR #1: review from ada (commented, 1 comment): Looks odd (${PR_1}#R1)`,
        '    Looks odd',
        '    ',
        `    [${t1}] src/chart.ts:12`,
        '      ada: Here',
        `${id}: PR #1: comment from ada: Any news? Still red here. (${PR_1}#C1)`,
        '    Any news?',
        '    Still red here.',
        '    → Each point is a hypothesis: check it against the code. Fix what is right the simplest way, decline ' +
          'hypothetical edge cases and speculative abstractions. Commit and push.',
        '    → Then stripbay resolve <thread>... "<two sentences at most, in English: what you did, or why not>": ' +
          'Stripbay signs the reply, gives none to a bot, and resolves the threads.',
        '    → Then one stripbay log <id> decision for the whole review, in the language of the ticket: what you fixed ' +
          'and declined in the title, why in the body. The owner reads it there, not in your conversation.',
        '    → A real design disagreement with a colleague: leave the thread open, stripbay blocked asks the owner.',
        '',
      ].join('\n'),
    );
    expect(await listen(store, id)).toBe('');
  }, 30_000);

  test('tells what it asked of a pull request merged or closed since in one line, with nothing to do', async () => {
    const { store, host } = setup(PR_1, PR_2);
    const id = inReview(store, 'Chart', PR_1, PR_2);
    host.set(PR_1, {
      checks: 'failing',
      failedChecks: [{ name: 'test', url: 'https://ci/test' }],
      feedback: [review('R1', 'changes_requested', 'Split this')],
      threads: [
        thread('T1', 'src/chart.ts', 12, said('R1', 'Here')),
        thread('T2', 'src/axis.ts', null, said('R1', 'And')),
      ],
    });
    host.set(PR_2, { mergeable: 'conflicting' });
    await sync(store, host, [PR_1]);
    await sync(store, host, [PR_2]);
    host.set(PR_1, { state: 'merged', mergeCommit: 'f00dfeed1234' });
    host.set(PR_2, { state: 'closed' });
    await sync(store, host);

    expect(await listen(store, id)).toBe(
      [
        `${id}: PR #1: CI failed on abc123: test (https://ci/test) [PR now merged: for information only]`,
        `${id}: PR #1: review from ada (changes requested, 2 comments): Split this (${PR_1}#R1) ` +
          '[PR now merged, 2 threads left open: for information only]',
        `${id}: PR #2: conflict with its base branch (${PR_2}) [PR now closed: for information only]`,
        `${id}: PR #1 merged as f00dfee (${PR_1})`,
        '    → Stop its preview. Stripbay removes the worktree and the branches of what it merged by itself: leave them.',
        "    → Apply the post-merge steps of the repo's CLAUDE.md, if any. Log nothing: the merge is journaled.",
        '',
      ].join('\n'),
    );
  }, 30_000);

  test('says nothing of a pull request with nothing to repair when the agent starts listening again', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    await sync(store, host);
    expect(ticketPrs(store, id)[0]?.state).toBe('open');
    expect(await listen(store, id)).toBe('');
  }, 30_000);
});

describe.concurrent('stripbay resolve', () => {
  test('answers the threads people opened, signed, resolves them all and journals it', async () => {
    const { store, host } = setup(PR_1);
    const id = inReview(store, 'Chart', PR_1);
    host.set(PR_1, {
      feedback: [review('R1', 'commented', 'Two things')],
      threads: [
        thread('T1', 'src/chart.ts', 12, said('R1', 'Here')),
        thread('T2', 'src/axis.ts', 3, { ...said('R1', 'And here'), author: 'copilot', bot: true }),
      ],
    });
    await sync(store, host);
    const [t1 = '', t2 = ''] = getTicketDetail(store, id, NO_LIVE).threads.map((each) => each.ref);
    const gh = fakeGh('{}');

    const resolved = await runCli(store.home, ['resolve', t1, t2, 'Moved it in 4f2a9c1.'], {
      sessionId: AGENT.sessionId,
      env: { STRIPBAY_GH: gh.binary },
    });
    expect(resolved.stderr).toBe('');
    expect(resolved.stdout).toBe(
      `${t1} resolved on PR #1, reply posted\n${t2} resolved on PR #1, no reply to an app\n`,
    );
    const calls = gh.calls();
    expect(calls).toHaveLength(3);
    expect(calls[0]).toStartWith(
      'api graphql --hostname github.com -f thread=T1 -f body=Claude here 👋 Moved it in 4f2a9c1.',
    );
    expect(calls[1]).toStartWith('api graphql --hostname github.com -f thread=T1 -f query=mutation');
    expect(calls[2]).toStartWith('api graphql --hostname github.com -f thread=T2 -f query=mutation');
    expect(getTicketDetail(store, id, NO_LIVE).threads).toEqual([]);
    const events = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.title.startsWith('Resolved'));
    expect(events.map((event) => [event.author, event.title])).toEqual([
      ['agent', `Resolved ${t1} on PR #1, with a reply`],
      ['agent', `Resolved ${t2} on PR #1`],
    ]);
  }, 30_000);

  test('refuses a thread it does not know, and a call that names none', async () => {
    const { store } = setup(PR_1);
    const unknown = await runCli(store.home, ['resolve', 't99', 'Done.']);
    expect(unknown.stderr).toContain('No review thread t99');
    const none = await runCli(store.home, ['resolve', 'Done.']);
    expect(none.stderr).toContain('Usage: stripbay resolve <thread>... ["<reply>"]');
  }, 30_000);
});

describe.concurrent('reading GitHub', () => {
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

    deleteTicket(store, open, USER);
    expect(prsToWatch(store)).toEqual([]);
    expect(store.db.query('SELECT url FROM pull_requests').all()).toEqual([{ url: PR_2 }]);
  });
});

describe.concurrent('the pace of the sync', () => {
  test('a conflict resolved and pushed is gone, and the pull request merged, without waiting for the minute', async () => {
    const { store, host } = setup(PR_1);
    host.set(PR_1, { mergeable: 'conflicting' });
    const id = inReview(store, 'Chart', PR_1);
    setStatus(store, id, 'done', USER);
    const prs = startSync(store, host);
    await until(() => ticketPrs(store, id)[0]?.mergeBlocker === 'conflict');
    host.set(PR_1, { mergeable: 'unknown', head: 'def456' });
    await until(() => ticketPrs(store, id)[0]?.mergeable === 'unknown');
    host.set(PR_1, { mergeable: 'mergeable' });
    await until(() => host.merges.length > 0);
    prs.stop();
    expect(ticketPrs(store, id)[0]).toMatchObject({ state: 'merged', mergeBlocker: null });
  });

  test('a settled pull request waits for the minute', async () => {
    const { store, host } = setup(PR_1);
    inReview(store, 'Chart', PR_1);
    const reads = countReads(host);
    const prs = startSync(store, host);
    await Bun.sleep(10 * QUICK_MS);
    prs.stop();
    expect(reads()).toBe(1);
  });

  test('a conflict nobody resolves goes back to the minute', async () => {
    const { store, host } = setup(PR_1);
    host.set(PR_1, { mergeable: 'conflicting' });
    inReview(store, 'Chart', PR_1);
    const reads = countReads(host);
    const prs = startSync(store, host);
    await Bun.sleep(2 * QUICK_FOR_MS);
    const whileNew = reads();
    await Bun.sleep(10 * QUICK_MS);
    prs.stop();
    expect(whileNew).toBeGreaterThan(1);
    expect(reads()).toBe(whileNew);
  });
});

const QUICK_MS = 5;
const QUICK_FOR_MS = 50;

// The server's sync, its minute never over within a test: only the quick pace reads again.
function startSync(store: Store, host: FakePrHost): PrSync {
  const pace = { everyMs: 60_000, unsettledEveryMs: QUICK_MS, unsettledForMs: QUICK_FOR_MS };
  const changes = watchChanges(store.db);
  changes.stop();
  return startPrSync(store, host, changes, {}, pace);
}

function countReads(host: FakePrHost): () => number {
  let reads = 0;
  const view = host.view;
  host.view = (pr) => {
    reads += 1;
    return view(pr);
  };
  return () => reads;
}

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
  const app = rest.find((value) => !value.startsWith('https://')) ?? 'storm';
  const { id } = createTicket(store, { app, title }, USER);
  claimTicket(store, id, AGENT, NO_LIVE);
  for (const url of urls) link(store, id, url);
  addEntry(store, id, { kind: 'summary', title: 'Done' }, AGENT);
  return id;
}

function review(id: string, verdict: PrVerdict, body: string): PrFeedback {
  return { id, url: `${PR_1}#${id}`, author: 'ada', verdict, body };
}

function comment(id: string, body: string): PrFeedback {
  return { id, url: `${PR_1}#${id}`, author: 'ada', verdict: null, body };
}

function thread(id: string, path: string, line: number | null, ...comments: PrThreadComment[]): PrThread {
  return { id, path, line, resolved: false, comments };
}

// What ada wrote in a thread, with the review it came with.
function said(reviewId: string, body: string): PrThreadComment {
  return { author: 'ada', bot: false, body, reviewId };
}

// The session that worked on the ticket listens on it for a moment, as its stripbay claim does.
function listen(store: Store, id: string): Promise<string> {
  return claimHere(store.home, [id], { sessionId: AGENT.sessionId });
}

// What Stripbay journaled on the ticket, with the link of each entry.
function journaled(store: Store, id: string): [string, string][] {
  const events = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.author === 'stripbay');
  return events.map((event) => [event.title, event.body]);
}

// The "PR #N not merged: <reason>" events Stripbay journaled on the ticket.
function notMerged(store: Store, id: string): string[] {
  const events = getTicketDetail(store, id, NO_LIVE).events.filter((event) => event.author === 'stripbay');
  return events.map((event) => event.title).filter((title) => title.includes('not merged'));
}

function link(store: Store, id: string, url: string): void {
  writeTx(store, () => linkPr(store, id, url, AGENT, nowIso()));
}

// Stripbay's own journal, as "kind source ticket title".
function stripbayJournal(store: Store): string[] {
  return listJournal(store, { limit: 100 }).map(
    (entry) => `${entry.kind} ${entry.source} ${entry.ticketId} ${entry.title}`,
  );
}
