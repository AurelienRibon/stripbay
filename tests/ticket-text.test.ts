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
import { createTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import { agent, fakeLauncher, NO_LIVE, tempDir, testStore } from './helpers';

const PR = 'https://github.com/me/stoic/pull/4';
const REWRITE: TicketRewrite = {
  title: 'Chart switch glitches on phones',
  body: 'Switching tabs replays the transition.',
  type: 'bug',
  priority: 'high',
  slug: 'chart-switch-glitch',
  tags: [],
};

function timelineOf(store: Store, id: string, events: number | 'all' = DEFAULT_EVENTS): string[] {
  const lines = formatTicketDetail(getTicketDetail(store, id, NO_LIVE), store.home, events).split('\n');
  const start = lines.findIndex((line) => line.startsWith('Timeline'));
  return start < 0 ? [] : lines.slice(start);
}

// What each line of a timeline says, without its event id and its date.
function said(lines: string[]): string[] {
  return lines.map((line) => line.replace(/^e\d+ \d\d-\d\d \d\d:\d\d /, ''));
}

describe('ticket text', () => {
  test('tells an agent what people wrote and did, without the bookkeeping of the ticket', async () => {
    const store = testStore();
    updateApp(store, 'stoic', { paths: [tempDir()] });
    const launcher = fakeLauncher();
    const { id } = createTicket(store, { app: 'stoic', title: 'Fix the chart' }, USER);
    await launchAgent(store, launcher, id, { model: 'claude-opus-5-5', effort: 'high' }, () => NO_LIVE);
    addEntry(store, id, { kind: 'progress', title: 'Reproduced' }, agent('s1'));
    writeTx(store, () => linkPr(store, id, PR, agent('s1'), nowIso()));
    addEntry(store, id, { kind: 'summary', title: 'Fixed' }, agent('s1'));
    addEntry(store, id, { kind: 'comment', title: 'Keep the old colors' }, USER);
    setStatus(store, id, 'doing', USER);
    claimTicket(store, id, agent('s2'), NO_LIVE);
    setStatus(store, id, 'review', agent('s2'), 'Nothing to change');
    setMergeBlocker(store, PR, 'conflict');
    noteFixing(store, id, agent('s2'));
    await resumeAgent(store, launcher, id, 's1', () => NO_LIVE);

    expect(said(timelineOf(store, id))).toEqual([
      'Timeline:',
      'progress (agent) Reproduced',
      'summary (agent) Fixed',
      'comment (user) Keep the old colors',
      'system (user) Status: review → doing',
      'system (agent) Status: doing → review',
      '    Nothing to change',
    ]);
    const all = said(timelineOf(store, id, 'all')).join('\n');
    for (const record of [
      'system (user) Created',
      'system (user) Agent launched: Opus 5.5, high effort',
      'system (agent) Status: todo → doing',
      'system (agent) Linked PR #4',
      'system (agent) Claimed',
      'system (agent) Fixing PR #4: conflict',
      'system (user) Agent resumed: s1',
    ]) {
      expect(all).toContain(record);
    }
  });

  test('counts the entries it cuts a long timeline to, and says how to read every event', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 'Fix the chart' }, USER);
    for (const title of ['One', 'Two', 'Three']) addEntry(store, id, { kind: 'progress', title }, agent('s1'));
    expect(said(timelineOf(store, id, 2))).toEqual([
      `Timeline (last 2 of 3 entries, docket show ${id} --events all prints every event):`,
      'progress (agent) Two',
      'progress (agent) Three',
    ]);
    expect(timelineOf(store, id, 'all')).toHaveLength(5);
  });

  test('has no timeline for a ticket nobody wrote on yet', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'stoic', title: 'Fix the chart' }, USER);
    expect(timelineOf(store, id)).toEqual([]);
    expect(said(timelineOf(store, id, 'all'))).toEqual(['Timeline:', 'system (user) Created']);
  });

  test('points to the text a ticket was rewritten from, printed only with every event', () => {
    const store = testStore();
    const typed = createTicket(store, { app: 'stoic', title: 'chart glitches when switching tabs on phone' }, USER);
    applyRewrite(store, typed, REWRITE, { type: false, priority: false });
    expect(said(timelineOf(store, typed.id))).toEqual([
      'Timeline:',
      'system (user) Rewritten by a language model from the line typed',
      `    → The text as written, if the ticket is unclear: docket show ${typed.id} --events all`,
    ]);
    expect(said(timelineOf(store, typed.id, 'all')).slice(-2)).toEqual([
      'system (user) Rewritten by a language model from the line typed',
      '    chart glitches when switching tabs on phone',
    ]);
  });
});
