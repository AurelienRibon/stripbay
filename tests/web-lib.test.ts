import { describe, expect, test } from 'bun:test';
import { contextColor, contextHint, contextLabel, effortLabel, modelTone } from '../web/src/lib/agent-setup';
import { injectNonBreakingSpaces } from '../web/src/lib/format';
import { liveStatus } from '../web/src/lib/live-status';
import { isOnWay, pointerWay } from '../web/src/lib/pointer-way';
import { popoverSpot } from '../web/src/lib/popover-spot';
import { sessionPresence, ticketPresence } from '../web/src/lib/presence';
import { springAt } from '../web/src/lib/spring';
import { age, localInputValue, startTime, timeUntil } from '../web/src/lib/time';
import { tooltipSpot } from '../web/src/lib/tooltip-spot';
import { keepIndents } from '../web/src/lib/typed-text';
import type {
  AgentLaunch,
  ApiError,
  App,
  Author,
  EventKind,
  LiveState,
  Priority,
  PullRequest,
  TicketEvent,
  LocalMerge,
  TicketSession,
  TicketStatus,
  TicketSummary,
} from '../src/core/types';
import { GROUP_BY_KEY, GROUPS, groupOf, inGroup } from '../web/src/app/groups';
import {
  awaitingLocalMerge,
  ciRepair,
  localMergeFact,
  localMergeProgress,
  mergeProgress,
  mergesOnApproval,
  prFacts,
  prTone,
  ticketMergeProgress,
  type Fact,
} from '../web/src/lib/prs';
import { deliveries, sessionToWake, workingSession } from '../web/src/ticket/sessions';
import { modelName } from '../src/core/agent-models';
import { resumeCommand } from '../src/core/resume-rules';

describe('web helpers', () => {
  test('an age is a relative time without its "ago"', () => {
    const at = Date.parse('2026-01-10T12:00:00Z');
    expect(age('2026-01-10T11:48:00Z', at)).toBe('12 min');
    expect(age('2026-01-10T09:00:00Z', at)).toBe('3 h');
    expect(age('2026-01-07T12:00:00Z', at)).toBe('3 days');
    expect(age('2026-01-10T11:59:50Z', at)).toBe('just now');
  });

  test('the resume command quotes the directory and the session id', () => {
    const session = { ...ticketSession("x'; rm -rf ~ #", 0), cwd: '/Users/me/My Repo' };
    expect(resumeCommand(session)).toBe(`cd '/Users/me/My Repo' && claude --resume 'x'\\''; rm -rf ~ #'`);
  });

  test('each of his words names the sessions it reached, none for words no session has nor listens for', () => {
    const events = [event(1, 'comment'), event(2, 'progress', 'agent'), event(3, 'comment'), event(4, 'system')];
    const caught = ticketSession('caught-up', 4);
    const behind = ticketSession('behind', 2);
    expect(deliveries(events, [behind])).toEqual(new Map([[1, { to: [behind], pending: false }]]));
    expect(deliveries(events, [caught, behind])).toEqual(
      new Map([
        [1, { to: [caught, behind], pending: false }],
        [3, { to: [caught], pending: false }],
      ]),
    );
    expect(deliveries([event(1, 'system')], [caught]).size).toBe(0);
  });

  test('a question asked on the side is no word to a session: it gets no receipt', () => {
    const caught = ticketSession('caught-up', 2);
    expect([...deliveries([event(1, 'comment'), event(2, 'aside')], [caught]).keys()]).toEqual([1]);
    expect(deliveries([event(1, 'aside')], [{ ...caught, listening: true }]).size).toBe(0);
  });

  test('words sent one after another are all on their way to the sessions listening, all delivered at once', () => {
    const events = [event(1, 'progress', 'agent'), event(2, 'comment'), event(3, 'comment')];
    const listening = { ...ticketSession('listening', 1), listening: true };
    const ended = ticketSession('ended', 1);
    const onTheirWay = { to: [listening], pending: true };
    expect(deliveries(events, [listening, ended])).toEqual(
      new Map([
        [2, onTheirWay],
        [3, onTheirWay],
      ]),
    );
    const told = { ...listening, seenEventId: 3 };
    const reached = { to: [told], pending: false };
    expect(deliveries(events, [told, ended])).toEqual(
      new Map([
        [2, reached],
        [3, reached],
      ]),
    );
  });
});

describe('the session at work on a ticket', () => {
  const live = running('busy');
  const holding = { ...ticketSession('holding', 0), claimed: true, live };
  const listening = { ...ticketSession('listening', 0), listening: true, live };

  test('is the running one the ticket is in doing for', () => {
    expect(workingSession([listening, holding])).toBe(holding);
    expect(workingSession([{ ...holding, live: null }])).toBeNull();
  });

  test('is the running one listening on a ticket nobody holds: it fixes a merge without taking the ticket', () => {
    expect(workingSession([ticketSession('ended', 0), listening])).toBe(listening);
    expect(workingSession([{ ...listening, live: null }])).toBeNull();
    expect(workingSession([{ ...ticketSession('deaf', 0), live }])).toBeNull();
  });

  test('is not one listening while it holds another ticket: its steps are for that one', () => {
    expect(workingSession([{ ...listening, claimedElsewhere: true }])).toBeNull();
  });
});

describe('the session a word of the owner wakes up', () => {
  const live: LiveState = {
    pid: 1,
    status: 'idle',
    name: null,
    jobId: 'job-1',
    setup: null,
    context: null,
    apiError: null,
  };
  const last = ticketSession('last', 0);
  const older = ticketSession('older', 0);

  test('is the one that worked on the ticket last, ended or sitting deaf in the background', () => {
    expect(sessionToWake({ status: 'review', sessions: [last, older] })).toBe(last);
    expect(sessionToWake({ status: 'done', sessions: [last] })).toBe(last);
    const deaf = { ...last, live };
    expect(sessionToWake({ status: 'review', sessions: [deaf] })).toBe(deaf);
  });

  test('is none when an agent listens already, or when Stripbay cannot resume the last one', () => {
    expect(sessionToWake({ status: 'review', sessions: [] })).toBeNull();
    expect(sessionToWake({ status: 'review', sessions: [last, { ...older, listening: true }] })).toBeNull();
    expect(sessionToWake({ status: 'dropped', sessions: [last] })).toBeNull();
    expect(sessionToWake({ status: 'review', sessions: [{ ...last, live: { ...live, jobId: null } }] })).toBeNull();
    expect(sessionToWake({ status: 'review', sessions: [{ ...last, live: { ...live, status: 'busy' } }] })).toBeNull();
  });
});

describe('merge progress', () => {
  test('a blocker an agent is fixing needs nobody else: amber, a conflict told apart', () => {
    const blocked = approvedPr('conflict', null);
    expect(mergeProgress(blocked, [])).toEqual({ label: 'Not merged: conflict', tone: 'red' });
    const resolving = approvedPr('conflict', '2026-01-01T10:00:00Z');
    expect(mergeProgress(resolving, [])).toEqual({ label: 'Resolving conflict', tone: 'amber', working: true });
    expect(mergeProgress(approvedPr('CI failed', '2026-01-01T10:00:00Z'), []).label).toBe('Fixing CI');
    expect(mergeProgress(approvedPr('draft', '2026-01-01T10:00:00Z'), []).label).toBe('Fixing: draft');
  });

  test('waits when GitHub cannot be read, whatever was last read of it', () => {
    const unread: PullRequest = { ...approvedPr('', null), mergeBlocker: null, refreshError: 'gh is not installed' };
    const waiting: Fact = { label: 'Waiting: Stripbay cannot read GitHub', tone: 'amber' };
    expect(mergeProgress(unread, [])).toEqual(waiting);
    expect(mergeProgress({ ...unread, mergeable: 'unknown' }, [])).toEqual(waiting);
    const onGitLab = { ...unread, url: 'https://gitlab.com/acme/storm/-/merge_requests/1' };
    expect(mergeProgress(onGitLab, []).label).toBe('Waiting: Stripbay cannot read GitLab');
  });

  test('a ticket its agent follows up on stays in Doing, its row telling the merge; in review the owner acts first', () => {
    const approved = { ...approvedPr('', null), mergeBlocker: null };
    const at = (status: TicketStatus) => ({ ...summaryOf('STORM-1', status), prs: [approved] });
    expect(groupOf(at('done'), STORM)).toBe('merging');
    expect(groupOf(at('doing'), STORM)).toBe('doing');
    expect(ticketMergeProgress(at('doing'), STORM)).toEqual({ label: 'Merging', tone: 'violet' });
    expect(ticketMergeProgress(at('review'), STORM)).toBeNull();
    expect(ticketMergeProgress(at('doing'), { ...STORM, manualMerge: true })).toBeNull();
  });

  test('approving has Stripbay merge the open pull requests, none in an app merged by hand', () => {
    const open: PullRequest = { ...approvedPr('', null), mergeBlocker: null };
    expect(mergesOnApproval({ prs: [open] }, STORM)).toBe(true);
    expect(mergesOnApproval({ prs: [open] }, undefined)).toBe(true);
    expect(mergesOnApproval({ prs: [open] }, { ...STORM, manualMerge: true })).toBe(false);
    expect(mergesOnApproval({ prs: [{ ...open, state: 'merged' }] }, STORM)).toBe(false);
    expect(mergesOnApproval({ prs: [] }, STORM)).toBe(false);
  });

  test('work to review and work blocked on the owner sit in groups of their own, under what waits on others', () => {
    expect(groupOf(summaryOf('STORM-1', 'review'), STORM)).toBe('review');
    expect(groupOf(summaryOf('STORM-1', 'blocked'), STORM)).toBe('blocked');
    expect(GROUPS.map((group) => group.key).slice(0, 3)).toEqual(['waiting', 'review', 'blocked']);
  });

  test('a ticket set aside waits on others in a group of its own, whatever its status', () => {
    const waiting = { reason: 'A review of the pull request by a colleague', since: '2026-01-02T10:00:00Z' };
    expect(groupOf({ ...summaryOf('STORM-1', 'review'), waiting }, STORM)).toBe('waiting');
    expect(groupOf({ ...summaryOf('STORM-1', 'blocked'), waiting }, STORM)).toBe('waiting');
  });

  test('the groups waiting on a decision show the last updated first, whatever the priority', () => {
    const at = (id: string, updatedAt: string, priority: Priority) => ({
      ...summaryOf(id, 'review'),
      updatedAt,
      priority,
    });
    const tickets = [
      at('STORM-1', '2026-01-03T10:00:00Z', 'urgent'),
      at('STORM-2', '2026-01-05T10:00:00Z', 'low'),
      at('STORM-3', '2026-01-04T10:00:00Z', 'normal'),
    ];
    expect(inGroup(tickets, GROUP_BY_KEY.review, STORM).map((ticket) => ticket.id)).toEqual([
      'STORM-2',
      'STORM-3',
      'STORM-1',
    ]);
    // Set aside, a ticket goes by the date it started to wait, the one its row shows.
    const since = (id: string, updatedAt: string, waitingSince: string) => ({
      ...at(id, updatedAt, 'normal'),
      waiting: { reason: '', since: waitingSince },
    });
    const waiting = [
      since('STORM-4', '2026-01-09T10:00:00Z', '2026-01-02T10:00:00Z'),
      since('STORM-5', '2026-01-01T10:00:00Z', '2026-01-06T10:00:00Z'),
    ];
    expect(inGroup(waiting, GROUP_BY_KEY.waiting, STORM).map((ticket) => ticket.id)).toEqual(['STORM-5', 'STORM-4']);
    expect(GROUP_BY_KEY.blocked.order).toBe('updated');
    expect(GROUP_BY_KEY.doing.order ?? 'priority').toBe('priority');
  });

  test('a scheduled ticket sits under Todo in a group of its own, the soonest start first', () => {
    const agent: AgentLaunch = { model: 'opus', effort: 'high' };
    const at = (id: string, startAt: string) => ({ ...summaryOf(id, 'todo'), pendingAgent: agent, startAt });
    const later = at('STORM-1', '2027-10-01T07:00:00.000Z');
    const sooner = at('STORM-2', '2026-12-29T08:00:00.000Z');
    expect(groupOf(later, STORM)).toBe('scheduled');
    expect(groupOf(summaryOf('STORM-3', 'todo'), STORM)).toBe('todo');
    const keys = GROUPS.map((group) => group.key);
    expect(keys.slice(keys.indexOf('todo'), keys.indexOf('todo') + 3)).toEqual(['todo', 'scheduled', 'backlog']);
    const scheduled = inGroup([later, summaryOf('STORM-3', 'todo'), sooner], GROUP_BY_KEY.scheduled, STORM);
    expect(scheduled.map((ticket) => ticket.id)).toEqual(['STORM-2', 'STORM-1']);
  });

  test('without GitHub, the branch tells where its merge stands, and an approved one waits in the banner', () => {
    const branch: LocalMerge = {
      branch: 'storm-1-chart',
      base: 'main',
      approved: false,
      blocker: null,
      fixingSince: null,
      mergedAt: null,
      mergeCommit: null,
    };
    expect(localMergeFact(branch)).toEqual({ label: 'Goes into main once approved', tone: 'muted' });
    const blocked = { ...branch, approved: true, blocker: 'conflict' };
    expect(localMergeFact(blocked)).toEqual({ label: 'Not merged: conflict', tone: 'red' });
    expect(localMergeProgress({ ...blocked, fixingSince: '2026-01-01T10:00:00Z' }).label).toBe('Resolving conflict');
    const merged = { ...branch, approved: true, mergedAt: '2026-01-01T10:00:00Z', mergeCommit: '4f2a9c1e0b' };
    expect(localMergeFact(merged)).toEqual({ label: 'Merged into main as 4f2a9c1', tone: 'violet' });
    expect(localMergeFact({ ...merged, mergeCommit: null }).label).toBe('Merged into main');

    const ticket = (status: TicketStatus, localMerge: LocalMerge) => ({ status, localMerge });
    expect(awaitingLocalMerge(ticket('done', blocked), STORM)).toBe(blocked);
    expect(awaitingLocalMerge(ticket('review', blocked), STORM)).toBeNull();
    expect(awaitingLocalMerge(ticket('done', merged), STORM)).toBeNull();
    expect(awaitingLocalMerge(ticket('done', blocked), { ...STORM, manualMerge: true })).toBeNull();
  });

  test('a conflict GitHub checks again after a push is not shown as still there', () => {
    const rechecked: PullRequest = { ...approvedPr('conflict', '2026-01-01T10:00:00Z'), mergeable: 'unknown' };
    const checking: Fact = { label: 'Checking for conflicts', tone: 'amber', working: true };
    expect([mergeProgress(rechecked, []), prTone(rechecked)]).toEqual([checking, 'amber']);
    expect(prTone(approvedPr('conflict', null))).toBe('red');
  });
});

describe('a red CI', () => {
  test('an agent is fixing turns amber and says so on the row, red otherwise', () => {
    const red: PullRequest = { ...approvedPr('', null), mergeBlocker: null, links: [], checks: 'failing' };
    const fixing = { ...red, ciFixingSince: '2026-01-01T10:00:00Z' };
    expect([prFacts(red), prTone(red), ciRepair([red])]).toEqual([[{ label: 'CI failed', tone: 'red' }], 'red', null]);
    const repair: Fact = { label: 'Fixing CI', tone: 'amber', working: true };
    expect([prFacts(fixing), prTone(fixing), ciRepair([red, fixing])]).toEqual([[repair], 'amber', repair]);
    expect(ciRepair([{ ...fixing, state: 'merged' }])).toBeNull();
  });
});

describe('agent presence', () => {
  const ended = ticketSession('ended', 0);
  const deaf = { ...ticketSession('deaf', 0), live: running('idle') };
  const listening = { ...ticketSession('listening', 0), listening: true, live: running('busy') };
  const stopped = { ...ticketSession('stopped', 0), listening: true, live: running('waiting') };
  const failed = { message: 'API Error: 403', at: '2026-01-01T00:00:00.000Z' };
  const stalled = { ...ticketSession('stalled', 0), listening: true, live: running('shell', failed) };

  test('a session listens, is stopped on the owner, hears nothing, or is gone', () => {
    expect([listening, stopped, deaf, ended].map(sessionPresence)).toEqual(['listening', 'needs-you', 'deaf', null]);
  });

  test("a ticket in an agent's hands says so when nobody listens, even once its sessions ended", () => {
    expect(ticketPresence('review', [ended])).toBe('deaf');
    expect(ticketPresence('doing', [deaf, ended])).toBe('deaf');
    expect(ticketPresence('review', [ended, listening])).toBe('listening');
    expect(ticketPresence('blocked', [listening, stopped])).toBe('needs-you');
    expect(ticketPresence('review', [])).toBeNull();
  });

  test('a session stopped on an API error says so first, listening or not', () => {
    expect(sessionPresence(stalled)).toBe('stalled');
    expect(sessionPresence({ ...stalled, listening: false })).toBe('stalled');
    expect(ticketPresence('doing', [listening, stopped, stalled])).toBe('stalled');
    expect(ticketPresence('done', [{ ...stalled, listening: false }])).toBeNull();
    expect(liveStatus(stalled.live)).toEqual({ label: 'stopped on an error', hint: 'API Error: 403' });
    expect(liveStatus(listening.live).label).toBe('working');
  });

  test('a ticket to do or closed shows an agent only while one listens on it', () => {
    expect(ticketPresence('todo', [deaf, ended])).toBeNull();
    expect(ticketPresence('done', [deaf])).toBeNull();
    expect(ticketPresence('done', [deaf, listening])).toBe('listening');
  });
});

describe('agent setup', () => {
  test('name any version of a model, the ones to come too, and show the rest as Claude Code names it', () => {
    expect(modelName('claude-opus-5-6')).toBe('Opus 5.6');
    expect(modelName('claude-sonnet-7')).toBe('Sonnet 7');
    expect(modelName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
    expect(modelName('opus')).toBe('Opus');
    expect(modelName('claude-new-1')).toBe('new-1');
    expect(modelTone('claude-fable-6-1')).toBe('tone-violet');
    expect(modelTone('claude-new-1')).toBe('tone-neutral');
    expect(effortLabel('xhigh')).toBe('X-High');
    expect(effortLabel('ultra')).toBe('ultra');
  });

  test('round the context to a glance, the exact count in its tooltip', () => {
    expect(contextLabel(850)).toBe('850 context');
    expect(contextLabel(51_513)).toBe('52k context');
    expect(contextLabel(999_499)).toBe('999k context');
    expect(contextLabel(999_500)).toBe('1.0M context');
    expect(contextHint(102_733)).toBe('102,733 tokens in its context, as of its last answer');
  });

  test('color the context by 100k tokens, the last color for 900k and beyond', () => {
    expect(contextColor(65_000)).toBe('var(--context-0)');
    expect(contextColor(100_000)).toBe('var(--context-1)');
    expect(contextColor(499_999)).toBe('var(--context-4)');
    expect(contextColor(965_000)).toBe('var(--context-9)');
    expect(contextColor(1_400_000)).toBe('var(--context-9)');
  });
});

describe('non-breaking spaces', () => {
  test('glue double punctuation and guillemets to their word', () => {
    expect(injectNonBreakingSpaces('Le besoin : suivre ; vite ! Non ? « oui »')).toBe(
      'Le besoin : suivre ; vite ! Non ? « oui »',
    );
  });

  test('leave text without a space before the mark alone', () => {
    expect(injectNonBreakingSpaces('Ready: https://example.com/a?b=c!')).toBe('Ready: https://example.com/a?b=c!');
  });
});

describe('quick launch popover', () => {
  const viewport = { width: 1440, height: 900 };
  const card = { width: 288, height: 220 };
  const button = (top: number) => ({ top, bottom: top + 26, left: 1300, right: 1380 });

  test('opens above the button, its right edge on the button, its caret on the middle', () => {
    expect(popoverSpot(button(500), card, viewport)).toEqual({ side: 'above', offset: 408, left: 1092, caret: 248 });
  });

  test('opens below when there is no room above, above again when there is more room there', () => {
    expect(popoverSpot(button(100), card, viewport)).toMatchObject({ side: 'below', offset: 134 });
    expect(popoverSpot(button(100), card, { ...viewport, height: 180 })).toMatchObject({ side: 'above' });
  });

  test('stays inside the viewport, its caret off the corners', () => {
    const near = { top: 500, bottom: 526, left: 0, right: 40 };
    expect(popoverSpot(near, card, viewport)).toMatchObject({ left: 8, caret: 16 });
  });
});

describe('tooltip spot', () => {
  const viewport = { width: 1000, height: 800 };
  const tip = { width: 100, height: 24 };
  const target = { top: 400, bottom: 420, left: 450, right: 550 };

  test('sits on the side asked for, centred on the target', () => {
    expect(tooltipSpot(target, tip, viewport, 'top')).toEqual({ side: 'top', top: 368, left: 450, caret: 50 });
    expect(tooltipSpot(target, tip, viewport, 'bottom')).toEqual({ side: 'bottom', top: 428, left: 450, caret: 50 });
    expect(tooltipSpot(target, tip, viewport, 'left')).toEqual({ side: 'left', top: 398, left: 342, caret: 12 });
    expect(tooltipSpot(target, tip, viewport, 'right')).toEqual({ side: 'right', top: 398, left: 558, caret: 12 });
  });

  test('flips to the opposite side when it has room', () => {
    const high = { top: 10, bottom: 30, left: 450, right: 550 };
    expect(tooltipSpot(high, tip, viewport, 'top')).toMatchObject({ side: 'bottom' });
    const edge = { top: 400, bottom: 420, left: 900, right: 990 };
    expect(tooltipSpot(edge, tip, viewport, 'right')).toMatchObject({ side: 'left' });
  });

  test('goes across when neither the side asked for nor its opposite has room', () => {
    const flat = { width: 1000, height: 40 };
    expect(tooltipSpot({ top: 10, bottom: 30, left: 450, right: 550 }, tip, flat, 'top')).toMatchObject({
      side: 'right',
      left: 558,
    });
    expect(tooltipSpot({ top: 10, bottom: 30, left: 850, right: 950 }, tip, flat, 'top')).toMatchObject({
      side: 'left',
      left: 742,
    });
    const tall = { width: 120, height: 800 };
    expect(tooltipSpot({ top: 400, bottom: 420, left: 10, right: 110 }, tip, tall, 'left')).toMatchObject({
      side: 'top',
    });
  });

  test('keeps the side asked for when no side has room', () => {
    const tiny = { width: 120, height: 40 };
    expect(tooltipSpot({ top: 10, bottom: 30, left: 10, right: 110 }, tip, tiny, 'bottom')).toMatchObject({
      side: 'bottom',
    });
  });

  test('stays inside the viewport along the target, its caret on the target, off the corners', () => {
    expect(tooltipSpot({ top: 400, bottom: 420, left: 20, right: 40 }, tip, viewport, 'top')).toMatchObject({
      left: 8,
      caret: 22,
    });
    expect(tooltipSpot({ top: 400, bottom: 420, left: 0, right: 4 }, tip, viewport, 'top')).toMatchObject({
      caret: 8,
    });
  });
});

describe('pointer way', () => {
  // A bubble above a wide target, the pointer leaving the target's top near its right end.
  const bubble = { top: 300, bottom: 390, left: 400, right: 600 };
  const way = pointerWay({ x: 700, y: 399 }, bubble);

  test('holds a pointer going straight to the bubble, a little off the line too', () => {
    expect(isOnWay({ x: 650, y: 395 }, way)).toBe(true);
    expect(isOnWay({ x: 652, y: 393 }, way)).toBe(true);
    expect(isOnWay({ x: 590, y: 380 }, way)).toBe(true);
  });

  test('lets go of a pointer heading anywhere else', () => {
    expect(isOnWay({ x: 700, y: 410 }, way)).toBe(false); // down
    expect(isOnWay({ x: 712, y: 399 }, way)).toBe(false); // away to the right
    expect(isOnWay({ x: 700, y: 360 }, way)).toBe(false); // up, past the bubble
  });
});

function ticketSession(sessionId: string, seenEventId: number): TicketSession {
  const at = '2026-01-01T00:00:00.000Z';
  return {
    ticketId: 'STORM-1',
    sessionId,
    cwd: '/x',
    branch: null,
    name: null,
    firstSeenAt: at,
    lastSeenAt: at,
    seenEventId,
    listening: false,
    claimed: false,
    claimedElsewhere: false,
    live: null,
  };
}

function running(status: string, apiError: ApiError | null = null): LiveState {
  return { pid: 1, status, name: null, jobId: null, setup: null, context: null, apiError };
}

function event(id: number, kind: EventKind, author: Author = 'user'): TicketEvent {
  const blank = {
    title: '',
    body: '',
    sessionId: null,
    artifacts: [],
    createdAt: '',
    handled: null,
    denied: null,
    aside: null,
  };
  return { id, ticketId: 'STORM-1', kind, author, ...blank };
}

const STORM: App = {
  key: 'storm',
  name: 'Storm',
  prefix: 'STORM',
  color: '#0284c7',
  paths: [],
  private: false,
  manualMerge: false,
  tags: [],
  agentInstructions: '',
  createdAt: '2026-01-01T10:00:00Z',
};

function summaryOf(id: string, status: TicketStatus): TicketSummary {
  return {
    id,
    app: 'storm',
    seq: 1,
    type: 'feature',
    status,
    priority: 'normal',
    title: id,
    body: '',
    tags: [],
    branch: null,
    slug: null,
    pendingAgent: null,
    startAt: null,
    waiting: null,
    createdBy: 'user',
    createdAt: '2026-01-01T10:00:00Z',
    updatedAt: '2026-01-01T10:00:00Z',
    closedAt: null,
    eventCount: 0,
    artifactCount: 0,
    lastEvent: null,
    openRequests: 0,
    sessions: [],
    prs: [],
    rewriting: false,
  };
}

function approvedPr(mergeBlocker: string, fixingSince: string | null): PullRequest {
  return {
    url: 'https://github.com/acme/storm/pull/1',
    number: 1,
    title: 'Chart',
    state: 'open',
    checks: 'passing',
    review: 'none',
    mergeable: mergeBlocker === 'conflict' ? 'conflicting' : 'mergeable',
    links: [{ ticketId: 'STORM-1', approved: true }],
    mergeBlocker,
    fixingSince,
    ciFixingSince: null,
    refreshedAt: '2026-01-01T10:00:00Z',
    refreshError: null,
  };
}

describe('spring', () => {
  test('its first swing goes the overshoot past its rest, and it settles there', () => {
    const swing = Math.max(...Array.from({ length: 1000 }, (_, i) => springAt(0.24, i / 1000)));
    expect(swing).toBeCloseTo(1.24, 3);
    expect(springAt(0.24, 1)).toBeCloseTo(1, 2);
  });
});

describe('typed text', () => {
  const nbsp = (count: number) => '\u00a0'.repeat(count);

  test('keep the indent of a line indented as code, in non-breaking spaces', () => {
    const prompt = 'Timeline:\n#12 11-17 15:20 comment (user) Title\n    body line\n      deeper\n\tafter a tab';
    expect(keepIndents(prompt)).toBe(
      `Timeline:\n#12 11-17 15:20 comment (user) Title\n${nbsp(4)}body line\n${nbsp(6)}deeper\n${nbsp(4)}after a tab`,
    );
  });

  test('leave markdown indents, blank lines and fenced code as typed', () => {
    const typed = '- item\n  - nested\n   three\n    \n````\n    code\n```\n    still code\n````\n    text';
    expect(keepIndents(typed)).toBe(
      '- item\n  - nested\n   three\n    \n````\n    code\n```\n    still code\n````\n' + `${nbsp(4)}text`,
    );
  });
});

describe('time to come', () => {
  const at = new Date(2026, 10, 29, 17, 40).getTime(); // a Sunday
  const local = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).toISOString();

  test('names the day of a start by how close it is', () => {
    expect(startTime(local(29, 19), at)).toBe('Today 19:00');
    expect(startTime(local(30, 9), at)).toBe('Tomorrow 09:00');
    expect(startTime(local(31, 18), at)).toBe('Tue 18:00');
    expect(startTime(local(36, 8, 30), at)).toBe('6 Dec 08:30');
  });

  test('gives the year of a start outside the current one', () => {
    expect(startTime(new Date(2027, 9, 1, 9).toISOString(), at)).toBe('1 Oct 2027 09:00');
    expect(startTime(new Date(2026, 9, 1, 9).toISOString(), at)).toBe('1 Oct 09:00');
    expect(startTime(new Date(2025, 9, 1, 9).toISOString(), at)).toBe('1 Oct 2025 09:00');
  });

  test('says how long until it', () => {
    expect(timeUntil(new Date(at + 40_000).toISOString(), at)).toBe('in 40 s');
    expect(timeUntil(new Date(at + 12 * 60_000).toISOString(), at)).toBe('in 12 min');
    expect(timeUntil(new Date(at + 3 * 3_600_000).toISOString(), at)).toBe('in 3 h');
    expect(timeUntil(new Date(at + 4 * 86_400_000).toISOString(), at)).toBe('in 4 days');
  });

  test('gives a datetime-local input its local wall time', () => {
    expect(localInputValue(new Date(2026, 10, 28, 9, 5).getTime())).toBe('2026-11-28T09:05');
  });
});
