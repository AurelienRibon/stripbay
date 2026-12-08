import { describe, expect, test } from 'bun:test';
import { updateApp } from '../src/core/apps';
import { claimTicket, findNext } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, openStore } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { startListening } from '../src/core/listeners';
import { launchAgent } from '../src/core/launch';
import { dueAgents, failPendingAgent, nextStartAt } from '../src/core/pending-agent';
import {
  scheduledAgent,
  scheduleLabel,
  scheduleTicket,
  setScheduledAgent,
  unscheduleTicket,
} from '../src/core/schedule';
import { formatStartAt, parseStartAt } from '../src/core/start-time';
import { finishRewrite } from '../src/core/rewrite';
import { createTicket, getTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import type { AgentLaunch } from '../src/core/types';
import { startServer } from '../src/server/main';
import { agent, fakeLauncher, liveMap, NO_LIVE, tempDir, testStore } from './helpers';

const OPUS: AgentLaunch = { model: 'claude-opus-5-5', effort: 'xhigh' };
const SONNET: AgentLaunch = { model: 'claude-sonnet-5-5', effort: 'medium' };

function inMinutes(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function scheduledStore() {
  const store = testStore();
  updateApp(store, 'storm', { paths: [tempDir()] });
  const { id } = createTicket(store, { app: 'storm', title: 'Check the T+1 decoding' }, USER);
  finishRewrite(store, id);
  return { store, id };
}

// Puts the ticket's start in the past, as when the server was down at its time.
function backdate(store: ReturnType<typeof testStore>, id: string, startAt: string): void {
  store.db.query('UPDATE tickets SET start_at = ? WHERE id = ?').run(startAt, id);
}

describe('start time', () => {
  test('reads a wall time in the owner zone, a named zone, an offset or UTC', () => {
    expect(parseStartAt('2026-11-28 09:00 Europe/Paris')).toBe('2026-11-28T08:00:00.000Z');
    expect(parseStartAt('2026-11-30T18:00 America/New_York')).toBe('2026-11-30T23:00:00.000Z');
    expect(parseStartAt('2026-11-28 09:00 +05:30')).toBe('2026-11-28T03:30:00.000Z');
    expect(parseStartAt('2026-11-28 9:05 UTC')).toBe('2026-11-28T09:05:00.000Z');
    expect(parseStartAt('2026-11-28T09:00Z')).toBe('2026-11-28T09:00:00.000Z');
    const local = new Date(2026, 10, 28, 9, 0).toISOString();
    expect(parseStartAt('2026-11-28 09:00')).toBe(local);
  });

  test('refuses what is no time, a day the month lacks, a time the clocks skip and an unknown zone', () => {
    expect(() => parseStartAt('tomorrow')).toThrow('"tomorrow" is not a start time, write it like "2026-11-28 09:00"');
    expect(() => parseStartAt('2026-02-30 10:00 UTC')).toThrow('2026-02-30 10:00 UTC does not exist');
    expect(() => parseStartAt('2026-03-29 02:30 Europe/Paris')).toThrow('does not exist');
    expect(() => parseStartAt('2026-11-28 09:00 Mars/Base')).toThrow('Unknown time zone "Mars/Base"');
  });

  test('shows the time in the zone it names', () => {
    expect(formatStartAt('2026-11-30T23:00:00.000Z', 'Europe/Paris')).toBe('2026-12-01 00:00 Europe/Paris');
    expect(formatStartAt('2026-11-30T23:00:00.000Z', 'America/New_York')).toBe('2026-11-30 18:00 America/New_York');
  });
});

describe('schedule', () => {
  test('sets the time and the agent of the ticket, and says so in its timeline', () => {
    const { store, id } = scheduledStore();
    const startAt = inMinutes(120);
    const ticket = scheduleTicket(store, id, { startAt, agent: OPUS }, USER);
    expect(ticket).toMatchObject({ status: 'todo', startAt, pendingAgent: OPUS });
    expect(scheduleLabel(ticket)).toBe(`${formatStartAt(startAt)}, Opus 5.5 at xhigh effort`);
    expect(getTicketDetail(store, id, NO_LIVE).events.at(-1)).toMatchObject({
      author: 'user',
      title: `Agent scheduled for ${formatStartAt(startAt)}: Opus 5.5, xhigh effort`,
    });
  });

  test('moves a ticket of the backlog to todo, and refuses one taken or a time past', () => {
    const { store, id } = scheduledStore();
    setStatus(store, id, 'backlog', USER);
    expect(scheduleTicket(store, id, { startAt: inMinutes(5), agent: OPUS }, USER).status).toBe('todo');
    expect(() => scheduleTicket(store, id, { startAt: inMinutes(-1), agent: OPUS }, USER)).toThrow('is past');
    setStatus(store, id, 'review', USER);
    expect(() => scheduleTicket(store, id, { startAt: inMinutes(5), agent: OPUS }, USER)).toThrow(
      `${id} is in review: only a ticket still to do starts at a set time`,
    );
  });

  test('is removed by the owner, or as the ticket leaves todo', () => {
    const { store, id } = scheduledStore();
    scheduleTicket(store, id, { startAt: inMinutes(5), agent: OPUS }, USER);
    expect(unscheduleTicket(store, id, USER)).toMatchObject({ startAt: null, pendingAgent: null });
    expect(getTicketDetail(store, id, NO_LIVE).events.at(-1)?.title).toBe('Schedule removed');

    scheduleTicket(store, id, { startAt: inMinutes(5), agent: OPUS }, USER);
    claimTicket(store, id, agent('s1'), NO_LIVE);
    expect(getTicket(store, id)).toMatchObject({ status: 'doing', startAt: null, pendingAgent: null });
    expect(getTicketDetail(store, id, NO_LIVE).events.slice(-2)).toMatchObject([
      { title: 'Status: todo → doing' },
      { title: 'Schedule removed', author: 'agent' },
    ]);
  });

  test('is due at its time only, and is no ticket for stripbay next to take', () => {
    const { store, id } = scheduledStore();
    const startAt = inMinutes(2);
    scheduleTicket(store, id, { startAt, agent: SONNET }, USER);
    expect(dueAgents(store)).toEqual([]);
    expect(nextStartAt(store)).toBe(startAt);
    expect(findNext(store, 'storm')).toBeNull();
    expect(dueAgents(store, inMinutes(3))).toEqual([{ ticketId: id, agent: SONNET, startAt }]);
    expect(nextStartAt(store, inMinutes(3))).toBeNull();
  });

  test('takes the agent set in Settings, Opus 5.5 at xhigh effort until one is', () => {
    const home = tempDir();
    expect(scheduledAgent(home)).toEqual(OPUS);
    expect(setScheduledAgent(home, SONNET)).toEqual(SONNET);
    expect(scheduledAgent(home)).toEqual(SONNET);
  });
});

describe('scheduled launch', () => {
  test('launches the agent of the schedule, by Stripbay, and the schedule is over', async () => {
    const { store, id } = scheduledStore();
    const launcher = fakeLauncher();
    const startAt = inMinutes(1);
    scheduleTicket(store, id, { startAt, agent: SONNET }, USER);
    const launched = await launchAgent(store, launcher, id, SONNET, () => NO_LIVE, { by: 'schedule', startAt });
    expect(launcher.requests).toMatchObject([SONNET]);
    expect(launched).toMatchObject({ status: 'doing', startAt: null, pendingAgent: null });
    const events = getTicketDetail(store, id, NO_LIVE).events;
    expect(events.find((event) => event.title.startsWith('Agent launched'))).toMatchObject({
      author: 'stripbay',
      title: 'Agent launched by its schedule: Sonnet 5.5, medium effort',
      body: '',
    });
    expect(events.map((event) => event.title)).not.toContain('Schedule removed');
  });

  test('says it is late when its time passed while Stripbay was not running', async () => {
    const { store, id } = scheduledStore();
    scheduleTicket(store, id, { startAt: inMinutes(5), agent: OPUS }, USER);
    const startAt = inMinutes(-30);
    backdate(store, id, startAt);
    await launchAgent(store, fakeLauncher(), id, OPUS, () => NO_LIVE, { by: 'schedule', startAt });
    const launch = getTicketDetail(store, id, NO_LIVE).events.find((event) => event.author === 'stripbay');
    expect(launch?.body).toBe(`It was due ${formatStartAt(startAt)}: Stripbay was not running then.`);
  });

  test('does not start a ticket a running session holds, and the timeline says why', async () => {
    const { store, id } = scheduledStore();
    const launcher = fakeLauncher();
    const startAt = inMinutes(5);
    scheduleTicket(store, id, { startAt, agent: OPUS }, USER);
    addEntry(store, id, { kind: 'progress', title: 'Looking at it' }, agent('s9'));
    startListening(store, [id], 's9', process.pid, nowIso());
    const live = liveMap({ sessionId: 's9' });
    const launch = launchAgent(store, launcher, id, OPUS, () => live, { by: 'schedule', startAt });
    await expect(launch).rejects.toThrow(`${id} is held by the running session s9`);
    failPendingAgent(store, id, `${id} is held by the running session s9`);
    expect(launcher.requests).toEqual([]);
    expect(getTicket(store, id)).toMatchObject({ status: 'todo', startAt: null });
    expect(getTicketDetail(store, id, NO_LIVE).events.at(-1)).toMatchObject({
      author: 'stripbay',
      title: 'Agent not launched by its schedule',
    });
  });
});

describe('across a restart of the server', () => {
  test('starts a ticket whose time passed while the server was down, and says it is late', async () => {
    const { store, id } = scheduledStore();
    const launcher = fakeLauncher();
    const options = { port: 0, launcher, changesEveryMs: 10 };
    const first = startServer({ ...options, store: openStore(store.home) });
    scheduleTicket(store, id, { startAt: inMinutes(60), agent: SONNET }, USER);
    await Bun.sleep(50);
    await first.stop();
    const startAt = inMinutes(-10);
    backdate(store, id, startAt);
    expect(launcher.requests).toEqual([]);

    const second = startServer({ ...options, store: openStore(store.home) });
    try {
      const launched = await waitFor(() => getTicket(store, id).status === 'doing');
      expect(launched).toBe(true);
      expect(launcher.requests).toMatchObject([SONNET]);
      expect(getTicketDetail(store, id, NO_LIVE).events.find((event) => event.author === 'stripbay')).toMatchObject({
        title: 'Agent launched by its schedule: Sonnet 5.5, medium effort',
        body: `It was due ${formatStartAt(startAt)}: Stripbay was not running then.`,
      });
    } finally {
      await second.stop();
    }
  });
});

async function waitFor(done: () => boolean): Promise<boolean> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (done()) return true;
    await Bun.sleep(10);
  }
  return false;
}
