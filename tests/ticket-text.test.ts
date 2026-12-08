import { describe, expect, test } from 'bun:test';
import { updateApp } from '../src/core/apps';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, writeTx, type Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { launchAgent } from '../src/core/launch';
import { linkPr, noteFixing, setMergeBlocker } from '../src/core/prs';
import { resumeAgent } from '../src/core/resume';
import { applyRewrite, type TicketRewrite } from '../src/core/rewrite';
import { DEFAULT_EVENTS, formatTicketDetail } from '../src/core/ticket-text';
import { createTicket, getTicketDetail, setStatus, updateTicket } from '../src/core/tickets';
import { agent, fakeLauncher, NO_LIVE, tempDir, testStore } from './helpers';

const PR = 'https://github.com/me/storm/pull/4';
const REWRITE: TicketRewrite = {
  title: 'Chart switch glitches on phones',
  body: 'Switching tabs replays the transition.',
  type: 'bug',
  priority: 'high',
  slug: 'chart-switch-glitch',
  tags: ['charts'],
};

function everyEvent(id: string): string {
  return `every event, status and tag changes too: stripbay show ${id} --events all`;
}

function timelineOf(store: Store, id: string, events: number | 'all' = DEFAULT_EVENTS): string[] {
  const lines = formatTicketDetail(getTicketDetail(store, id, NO_LIVE), store.home, events).split('\n');
  const start = lines.findIndex((line) => line.startsWith('## Timeline'));
  return start < 0 ? [] : lines.slice(start).filter(Boolean);
}

// What each line of a timeline says, without its event id and its date.
function said(lines: string[]): string[] {
  return lines.map((line) => line.replace(/^### e\d+ \d\d-\d\d \d\d:\d\d /, ''));
}

describe('ticket text', () => {
  test('tells an agent what people wrote, without the events Stripbay records', async () => {
    const store = testStore();
    updateApp(store, 'storm', { paths: [tempDir()] });
    const launcher = fakeLauncher();
    const { id } = createTicket(store, { app: 'storm', title: 'Fix the chart' }, USER);
    await launchAgent(store, launcher, id, { model: 'claude-opus-5-5', effort: 'high' }, () => NO_LIVE);
    addEntry(store, id, { kind: 'progress', title: 'Reproduced' }, agent('s1'));
    writeTx(store, () => linkPr(store, id, PR, agent('s1'), nowIso()));
    addEntry(store, id, { kind: 'summary', title: 'Fixed' }, agent('s1'));
    addEntry(store, id, { kind: 'comment', title: 'Keep the old colors' }, USER);
    updateTicket(store, id, { tags: ['charts'] }, USER);
    setStatus(store, id, 'doing', USER);
    claimTicket(store, id, agent('s2'), NO_LIVE);
    setStatus(store, id, 'review', agent('s2'), 'Nothing to change');
    setMergeBlocker(store, PR, 'conflict');
    noteFixing(store, id, agent('s2'));
    await resumeAgent(store, launcher, id, 's1', () => NO_LIVE);

    expect(said(timelineOf(store, id))).toEqual([
      `## Timeline (${everyEvent(id)})`,
      'progress (agent) Reproduced',
      'summary (agent) Fixed',
      'comment (user) Keep the old colors',
    ]);
    const all = said(timelineOf(store, id, 'all')).join('\n');
    for (const record of [
      'system (user) Created',
      'system (user) Agent launched: Opus 5.5, high effort',
      'system (agent) Status: todo → doing',
      'system (agent) Linked PR #4',
      'system (user) Tags: none → charts',
      'system (user) Status: review → doing',
      'system (agent) Status: doing → review\nNothing to change',
      'system (agent) Claimed',
      'system (agent) Fixing PR #4: conflict',
      'system (user) Agent resumed: s1',
    ]) {
      expect(all).toContain(record);
    }
  });

  test('counts the entries it cuts a long timeline to, and says how to read every event', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Fix the chart' }, USER);
    for (const title of ['One', 'Two', 'Three']) addEntry(store, id, { kind: 'progress', title }, agent('s1'));
    expect(said(timelineOf(store, id, 2))).toEqual([
      `## Timeline (last 2 of 3 entries; ${everyEvent(id)})`,
      'progress (agent) Two',
      'progress (agent) Three',
    ]);
    expect(timelineOf(store, id, 'all')).toHaveLength(5);
  });

  test('says there is no timeline on a ticket nobody wrote on yet', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Fix the chart' }, USER);
    expect(timelineOf(store, id)).toEqual(['## Timeline', 'No entries yet.']);
    expect(said(timelineOf(store, id, 'all'))).toEqual(['## Timeline', 'system (user) Created']);
  });

  test('leaves out the rewrite of a ticket and the tags it picked, printed only with every event', () => {
    const store = testStore();
    const typed = createTicket(store, { app: 'storm', title: 'chart glitches when switching tabs on phone' }, USER);
    applyRewrite(store, typed, REWRITE, { title: false, type: false, priority: false });
    expect(timelineOf(store, typed.id)).toEqual(['## Timeline', 'No entries yet.']);
    expect(said(timelineOf(store, typed.id, 'all')).slice(-4)).toEqual([
      'system (user) Rewritten by a language model from the line typed',
      'chart glitches when switching tabs on phone',
      'system (stripbay) Tags: none → charts',
      'Picked by a language model from the ticket as written',
    ]);
  });

  test('nests the headings people wrote under the section that holds them, fenced code aside', () => {
    const store = testStore();
    updateApp(store, 'storm', { agentInstructions: '# Deploys\nStaging only.' });
    const body = '# Repro\nOpen it.\n```sh\n# a comment\n```\n###### Deep';
    const { id } = createTicket(store, { app: 'storm', title: 'Fix the chart', body }, USER);
    addEntry(store, id, { kind: 'summary', title: 'Fixed', body: '## Changes\nOne.' }, agent('s1'));
    const text = formatTicketDetail(getTicketDetail(store, id, NO_LIVE), store.home, DEFAULT_EVENTS);
    expect(text).toContain('## Description\n\n### Repro\nOpen it.\n```sh\n# a comment\n```\n###### Deep');
    expect(text).toContain('## Instructions of the owner for every storm ticket\n\n### Deploys\nStaging only.');
    expect(text).toMatch(/### e\d+ .* summary \(agent\) Fixed\n\n##### Changes\nOne\.$/);
  });
});
