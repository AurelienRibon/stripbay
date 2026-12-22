import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claimTicket } from '../src/core/claim';
import {
  askConclusion,
  conclusionsToWrite,
  QUIET_MS,
  WRAP_UP_MS,
  type Concluder,
  type ConclusionBrief,
  type ConclusionToWrite,
} from '../src/core/conclude';
import { formatConclusion, saveConclusion, tidyConclusion } from '../src/core/conclusions';
import { USER } from '../src/core/context';
import { nowIso, type Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import type { LiveMap } from '../src/core/live';
import { linkPr, markMerged, savePrSnapshot } from '../src/core/prs';
import { resetTicket } from '../src/core/reset';
import { formatTicketDetail } from '../src/core/ticket-text';
import { createTicket, getTicket, getTicketDetail, setStatus, updateTicket } from '../src/core/tickets';
import type { Conclusion, ConclusionContent, JournalPage, TicketDetail } from '../src/core/types';
import { describeBrief } from '../src/llm/concluder';
import { startServer, type RunningServer } from '../src/server/main';
import { agent, liveMap, NO_LIVE, OPEN_PR, tempDir, testStore } from './helpers';

const AGENT = agent('the-session');
const PR = 'https://github.com/acme/storm/pull/7';
const SECOND = 1000;
const WRITTEN: ConclusionContent = {
  effects: ['Production server: version 2.4 deployed, `CHART_FPS` set in its `.env`, restarted e2'],
  left: ['Phones: nothing tells a build went to TestFlight e2'],
};

describe('the conclusion of a ticket', () => {
  test('is due once the ticket is closed as done and nothing new came for a while', () => {
    const store = testStore();
    const id = inReview(store);
    expect(conclusionOf(store, id)).toBeNull();

    const closed = close(store, id);
    expect(conclusionOf(store, id)).toEqual({ content: null, writtenAt: null, error: null, pending: true });
    expect(dueAt(store, closed + QUIET_MS - SECOND)).toEqual([]);

    const [due] = dueAt(store, closed + QUIET_MS);
    expect(due?.ticketId).toBe(id);
    expect(due?.brief.ticket).toContain('The chart flickers');
    expect(due?.brief.ticket).toContain('summary (agent) Fixed');
    expect(due?.brief.ticket).toContain('Status: review → done');
    expect(due?.brief).toMatchObject({ said: [], earlier: null });
  });

  test('is kept at the top of the ticket, and written once', () => {
    const store = testStore();
    const id = inReview(store);
    const closed = close(store, id);
    write(store, dueAt(store, closed + QUIET_MS));

    expect(conclusionOf(store, id)).toMatchObject({ content: WRITTEN, error: null, pending: false });
    expect(dueAt(store, closed + QUIET_MS + SECOND)).toEqual([]);
    expect(dueAt(store, closed + 2 * WRAP_UP_MS)).toEqual([]);
  });

  test('written before conclusions told side effects is none, and not written again until asked', () => {
    const store = testStore();
    const id = inReview(store);
    const closed = close(store, id);
    write(store, dueAt(store, closed + QUIET_MS));
    const old = JSON.stringify({ done: ['The chart no longer flickers'], left: [] });
    store.db.query('UPDATE conclusions SET content = ? WHERE ticket_id = ?').run(old, id);

    expect(conclusionOf(store, id)).toMatchObject({ content: null, error: null, pending: false });
    expect(dueAt(store, closed + 2 * WRAP_UP_MS)).toEqual([]);
  });

  test('waits for the pull request Stripbay still has to merge', () => {
    const store = testStore();
    const id = inReview(store);
    linkPr(store, id, PR, AGENT, nowIso());
    savePrSnapshot(store, PR, OPEN_PR, nowIso());
    const closed = close(store, id);
    expect(dueAt(store, closed + QUIET_MS)).toEqual([]);

    markMerged(store, PR);
    expect(dueAt(store, closed + QUIET_MS).map((due) => due.ticketId)).toEqual([id]);
  });

  test('waits for its agent to wrap up, and reads what it said once the ticket closed', () => {
    const store = testStore();
    const id = inReview(store);
    const closed = close(store, id);
    const projects = transcript([
      { at: closed - 5 * SECOND, text: 'Handed over for review.' },
      { at: closed + 10 * SECOND, text: 'Merged. Waiting for the server to update.' },
      { at: closed + 40 * SECOND, text: 'The server runs the merge commit.' },
    ]);
    const at = (ms: number, live: LiveMap = NO_LIVE) =>
      conclusionsToWrite(store, live, new Set(), closed + ms, projects);

    expect(at(40 * SECOND + QUIET_MS - SECOND)).toEqual([]);
    expect(at(40 * SECOND + QUIET_MS, liveMap({ sessionId: AGENT.sessionId, status: 'busy' }))).toEqual([]);

    const [due] = at(40 * SECOND + QUIET_MS, liveMap({ sessionId: AGENT.sessionId, status: 'idle' }));
    expect(due?.brief.said.map((words) => words.text)).toEqual([
      'Merged. Waiting for the server to update.',
      'The server runs the merge commit.',
    ]);
    expect(due?.basis.saidUntil).toBe(new Date(closed + 40 * SECOND).toISOString());
  });

  test('is written again when its agent speaks again soon after, and no more once it moved on', () => {
    const store = testStore();
    const id = inReview(store);
    const closed = close(store, id);
    const said = [{ at: closed + 10 * SECOND, text: 'Merged.' }];
    const at = (ms: number) => conclusionsToWrite(store, NO_LIVE, new Set(), closed + ms, transcript(said));
    write(store, at(10 * SECOND + QUIET_MS));
    expect(at(5 * 60 * SECOND)).toEqual([]);

    said.push({ at: closed + 4 * 60 * SECOND, text: 'Release 1.2.0 is published.' });
    expect(at(4 * 60 * SECOND + QUIET_MS - SECOND)).toEqual([]);
    const again = at(4 * 60 * SECOND + QUIET_MS);
    expect(again[0]?.brief.said.map((words) => words.text)).toEqual(['Merged.', 'Release 1.2.0 is published.']);
    expect(again[0]?.brief.earlier).toEqual(WRITTEN);
    write(store, again);

    said.push({ at: closed + WRAP_UP_MS + SECOND, text: 'On to another ticket.' });
    expect(at(WRAP_UP_MS + SECOND + QUIET_MS)).toEqual([]);
  });

  test('leaves out the words of an agent that took another ticket since', () => {
    const store = testStore();
    const id = inReview(store);
    const closed = close(store, id);
    const said = [{ at: closed + 10 * SECOND, text: 'Merged.' }];
    const at = (ms: number) => conclusionsToWrite(store, NO_LIVE, new Set(), closed + ms, transcript(said));
    write(store, at(10 * SECOND + QUIET_MS));

    const other = createTicket(store, { app: 'storm', title: 'Another one' }, USER);
    claimTicket(store, other.id, AGENT, NO_LIVE);
    said.push({ at: closed + 4 * 60 * SECOND, text: 'Reproduced the other bug.' });
    expect(at(4 * 60 * SECOND + QUIET_MS)).toEqual([]);
  });

  test('is written again when an entry comes on the timeline or a pull request changes state', () => {
    const store = testStore();
    const id = inReview(store);
    linkPr(store, id, PR, AGENT, nowIso());
    savePrSnapshot(store, PR, OPEN_PR, nowIso());
    const closed = setStatusDone(store, id, { leavePrsOpen: true });
    write(store, dueAt(store, closed + QUIET_MS));
    expect(dueAt(store, closed + 10 * QUIET_MS)).toEqual([]);

    markMerged(store, PR);
    const merged = dueAt(store, closed + 10 * QUIET_MS);
    expect(merged.map((due) => due.ticketId)).toEqual([id]);
    expect(merged[0]?.brief.earlier).toEqual(WRITTEN);
    write(store, merged);
    expect(dueAt(store, closed + 10 * QUIET_MS)).toEqual([]);

    addEntry(store, id, { kind: 'comment', title: 'Deployed on the box' }, AGENT);
    const commented = Date.parse(getTicket(store, id).updatedAt);
    expect(dueAt(store, commented + QUIET_MS - SECOND)).toEqual([]);
    expect(dueAt(store, commented + QUIET_MS)[0]?.brief.ticket).toContain('Deployed on the box');
  });

  test('is left alone by what Stripbay records on the ticket, and by a side question', () => {
    const store = testStore();
    const id = inReview(store);
    const closed = close(store, id);
    write(store, dueAt(store, closed + QUIET_MS));

    updateTicket(store, id, { tags: ['ui'] }, USER);
    store.db.run(
      `INSERT INTO events (ticket_id, kind, author, title, created_at) VALUES (?, 'aside', 'user', 'Why?', ?)`,
      [id, nowIso()],
    );
    expect(dueAt(store, Date.now() + 10 * QUIET_MS)).toEqual([]);
  });

  test('of a ticket closed again waits for the next one, the earlier one given to the model', () => {
    const store = testStore();
    const id = inReview(store);
    write(store, dueAt(store, close(store, id) + QUIET_MS));

    setStatus(store, id, 'doing', AGENT);
    expect(conclusionOf(store, id)).toBeNull();
    expect(dueAt(store, Date.now() + 10 * QUIET_MS)).toEqual([]);

    store.db.run(`UPDATE conclusions SET written_at = '2026-01-01T00:00:00.000Z'`);
    addEntry(store, id, { kind: 'summary', title: 'Fixed on Android too' }, AGENT);
    const closed = close(store, id);
    expect(conclusionOf(store, id)).toMatchObject({ content: WRITTEN, pending: true });
    expect(dueAt(store, closed + QUIET_MS)[0]?.brief).toMatchObject({ earlier: WRITTEN });
  });

  test('is none for a ticket closed with nothing written on it', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Never mind' }, USER);
    const closed = close(store, id);
    expect(conclusionOf(store, id)).toEqual({ content: null, writtenAt: null, error: null, pending: false });
    expect(dueAt(store, closed + 10 * QUIET_MS)).toEqual([]);
  });

  test('that could not be written says why, keeps the one before, and is not tried again by itself', () => {
    const store = testStore();
    const id = inReview(store);
    const closed = close(store, id);
    const [due] = dueAt(store, closed + QUIET_MS);
    if (!due) throw new Error('nothing due');
    saveConclusion(store, id, due.basis, { error: 'Claude Code: API Error: 529' }, nowIso());

    expect(conclusionOf(store, id)).toMatchObject({
      content: null,
      error: 'Claude Code: API Error: 529',
      pending: false,
    });
    expect(dueAt(store, closed + 10 * QUIET_MS)).toEqual([]);

    saveConclusion(store, id, due.basis, { content: WRITTEN }, nowIso());
    saveConclusion(store, id, due.basis, { error: 'Claude Code gave no answer within 90 s' }, nowIso());
    expect(conclusionOf(store, id)).toMatchObject({
      content: WRITTEN,
      error: 'Claude Code gave no answer within 90 s',
    });
  });

  test('is written at once when the owner asks, for a ticket closed before Stripbay wrote them too', () => {
    const store = testStore();
    const id = inReview(store);
    const closed = close(store, id);
    store.db.run('DELETE FROM conclusions');
    expect(conclusionOf(store, id)).toBeNull();
    expect(dueAt(store, closed + 10 * QUIET_MS)).toEqual([]);

    expect(askConclusion(store, id)).toMatchObject({ content: null, pending: true });
    const due = dueAt(store, closed);
    expect(due.map((each) => each.ticketId)).toEqual([id]);
    expect(conclusionsToWrite(store, NO_LIVE, new Set([id]), closed)).toEqual([]);
    write(store, due);
    expect(conclusionOf(store, id)).toMatchObject({ content: WRITTEN, pending: false });

    expect(askConclusion(store, id)).toMatchObject({ content: WRITTEN, pending: true });
    expect(dueAt(store, closed)[0]?.brief.earlier).toEqual(WRITTEN);
  });

  test('is asked of a ticket closed as done only', () => {
    const store = testStore();
    const id = inReview(store);
    expect(() => askConclusion(store, id)).toThrow(`${id} is review: only a ticket closed as done has one`);
    setStatus(store, id, 'dropped', USER);
    expect(() => askConclusion(store, id)).toThrow('only a ticket closed as done has one');
    expect(conclusionOf(store, id)).toBeNull();
  });

  test('goes with the work of a ticket that is reset', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Wrong app' }, USER);
    addEntry(store, id, { kind: 'comment', title: 'A word' }, USER);
    write(store, dueAt(store, close(store, id) + QUIET_MS));
    setStatus(store, id, 'todo', USER);
    resetTicket(store, id, NO_LIVE);
    expect(store.db.query('SELECT * FROM conclusions').all()).toEqual([]);
  });

  test('reads in the text of the ticket, before its timeline', () => {
    const store = testStore();
    const id = inReview(store);
    write(store, dueAt(store, close(store, id) + QUIET_MS));
    const text = formatTicketDetail(getTicketDetail(store, id, NO_LIVE), store.home, 'all');
    expect(text).toContain('## Conclusion (written by a language model on ');
    expect(text).toContain(`Side effects:
- Production server: version 2.4 deployed, \`CHART_FPS\` set in its \`.env\`, restarted e2

Left to do:
- Phones: nothing tells a build went to TestFlight e2

## Timeline`);
    expect(formatConclusion({ ...WRITTEN, left: [] })).toEndWith('restarted e2\n\nNothing left to do.');
    expect(formatConclusion({ effects: [], left: [] })).toBe('No side effect.\n\nNothing left to do.');
  });
});

describe('what the model reads', () => {
  const BRIEF: ConclusionBrief = {
    ticket: '# STORM-1 [bug · normal · done] The chart flickers',
    said: [],
    earlier: null,
  };

  test('is the ticket alone when its agent said nothing and no conclusion came before', () => {
    expect(describeBrief(BRIEF)).toBe(BRIEF.ticket);
  });

  test('ends on what the agent said once the ticket closed, then on the conclusion written before', () => {
    const said = [{ at: '2026-01-02T10:00:00.000Z', text: 'The server runs the merge commit.' }];
    const text = describeBrief({ ...BRIEF, said, earlier: WRITTEN });
    expect(text).toStartWith(BRIEF.ticket);
    expect(text).toContain(
      '## What its agent wrote in its conversation once the ticket closed, oldest first\n\n### 01-02 ',
    );
    expect(text).toContain('The server runs the merge commit.\n\n## The report written earlier');
    expect(text).toEndWith(formatConclusion(WRITTEN));
  });

  test('leaves the middle of a ticket too long to read whole', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'A long one' }, USER);
    for (let step = 0; step < 4; step++) {
      addEntry(store, id, { kind: 'progress', title: `Step ${step}`, body: 'x'.repeat(60_000) }, AGENT);
    }
    const [due] = dueAt(store, close(store, id) + QUIET_MS);
    expect(due?.brief.ticket.length).toBeLessThan(151_000);
    expect(due?.brief.ticket).toStartWith(`# ${id}`);
    expect(due?.brief.ticket).toContain('characters of the timeline left out here');
    expect(due?.brief.ticket).toEndWith('Status: todo → done');
  });
});

describe('what the model wrote', () => {
  test('is tidied: no empty line, no list longer than the top of a ticket holds', () => {
    const many = Array.from({ length: 20 }, (_, index) => ` item ${index} `);
    const tidy = tidyConclusion({ effects: ['', ...many], left: [' ', ...many] });
    expect(tidy.effects).toHaveLength(8);
    expect(tidy.effects[0]).toBe('item 0');
    expect(tidy.left).toHaveLength(4);
    expect(tidy.left[0]).toBe('item 0');
  });

  test('may tell nothing: most tickets have no side effect and leave nothing', () => {
    expect(tidyConclusion({ effects: [' '], left: [] })).toEqual({ effects: [], left: [] });
  });
});

describe('the server', () => {
  let server: RunningServer;
  let store: Store;
  let base: string;
  let conclude: Concluder;
  const read: ConclusionBrief[] = [];

  beforeAll(() => {
    store = testStore();
    const concluder: Concluder = (brief) => {
      read.push(brief);
      return conclude(brief);
    };
    server = startServer({ store, port: 0, webDist: tempDir(), concluder, changesEveryMs: 20 });
    base = `http://127.0.0.1:${server.port}`;
  });
  afterAll(() => server.stop());

  test('writes the conclusion the owner asks for in the background, and journals it', async () => {
    const id = inReview(store);
    close(store, id);
    conclude = async () => ({ ...WRITTEN, effects: WRITTEN.effects.map((item) => ` ${item} `).concat('') });
    const asked = await api<TicketDetail>('POST', `/api/tickets/${id}/conclusion`);
    expect(asked.conclusion).toMatchObject({ content: null, pending: true });

    const ticket = await waitForTicket(id, (now) => now.conclusion?.pending === false);
    expect(ticket.conclusion).toMatchObject({ content: WRITTEN, error: null });
    expect(read.at(-1)?.ticket).toContain('The chart flickers');
    const journal = await api<JournalPage>('GET', '/api/journal');
    expect(journal.entries.find((entry) => entry.ticketId === id)).toMatchObject({
      source: 'conclude',
      kind: 'action',
      title: `Wrote the conclusion of ${id} with a model`,
    });
  });

  test('says why no conclusion was written, journals it, and tries again when asked', async () => {
    const id = inReview(store);
    close(store, id);
    conclude = async () => {
      throw new Error('Claude Code: API Error: 529');
    };
    await api<TicketDetail>('POST', `/api/tickets/${id}/conclusion`);
    const failed = await waitForTicket(id, (now) => now.conclusion?.pending === false);
    expect(failed.conclusion).toMatchObject({ content: null, error: 'Claude Code: API Error: 529' });
    const journal = await api<JournalPage>('GET', '/api/journal');
    expect(journal.entries.find((entry) => entry.ticketId === id)).toMatchObject({
      source: 'conclude',
      kind: 'problem',
      title: `Conclusion of ${id} not written`,
    });

    conclude = async () => null;
    await api<TicketDetail>('POST', `/api/tickets/${id}/conclusion`);
    const declined = await waitForTicket(id, (now) => now.conclusion?.pending === false);
    expect(declined.conclusion).toMatchObject({ content: null, error: 'The model wrote no conclusion' });

    conclude = async () => WRITTEN;
    await api<TicketDetail>('POST', `/api/tickets/${id}/conclusion`);
    const written = await waitForTicket(id, (now) => now.conclusion?.content !== null);
    expect(written.conclusion).toMatchObject({ content: WRITTEN, error: null, pending: false });
  });

  test('refuses the conclusion of a ticket that is not done', async () => {
    const refused = await fetch(`${base}/api/tickets/${inReview(store)}/conclusion`, { method: 'POST' });
    expect(refused.status).toBe(409);
  });

  async function waitForTicket(id: string, done: (ticket: TicketDetail) => boolean): Promise<TicketDetail> {
    for (let attempt = 0; attempt < 200; attempt++) {
      const ticket = await api<TicketDetail>('GET', `/api/tickets/${id}`);
      if (done(ticket)) return ticket;
      await Bun.sleep(10);
    }
    throw new Error(`Ticket ${id} did not change in time`);
  }

  async function api<T>(method: string, path: string): Promise<T> {
    const response = await fetch(`${base}${path}`, { method });
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    return JSON.parse(await response.text());
  }
});

describe('a server without a model to write conclusions', () => {
  test('takes no request for one', async () => {
    const store = testStore();
    const id = inReview(store);
    close(store, id);
    const server = startServer({ store, port: 0, webDist: tempDir() });
    try {
      const refused = await fetch(`http://127.0.0.1:${server.port}/api/tickets/${id}/conclusion`, { method: 'POST' });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({ error: 'This server runs no model to write conclusions' });
    } finally {
      server.stop();
    }
  });
});

// A ticket its agent handed over for review.
function inReview(store: Store): string {
  const { id } = createTicket(store, { app: 'storm', title: 'The chart flickers' }, USER);
  claimTicket(store, id, AGENT, NO_LIVE);
  addEntry(store, id, { kind: 'summary', title: 'Fixed' }, AGENT);
  return id;
}

// The owner closes the ticket as done. Returns when, in ms.
function close(store: Store, id: string): number {
  return setStatusDone(store, id, {});
}

function setStatusDone(store: Store, id: string, { leavePrsOpen = false }): number {
  const ticket = updateTicket(store, id, { status: 'done', leavePrsOpen }, USER);
  return Date.parse(ticket.closedAt ?? '');
}

function conclusionOf(store: Store, id: string): Conclusion | null {
  return getTicketDetail(store, id, NO_LIVE).conclusion;
}

// The conclusions to write at that time, with no agent running and none that said anything.
function dueAt(store: Store, now: number): ConclusionToWrite[] {
  return conclusionsToWrite(store, NO_LIVE, new Set(), now, tempDir());
}

function write(store: Store, due: ConclusionToWrite[]): void {
  if (!due.length) throw new Error('No conclusion is due');
  for (const { ticketId, basis } of due) saveConclusion(store, ticketId, basis, { content: WRITTEN }, nowIso());
}

// The transcript of the agent's session, holding what it said and when (ms). Returns the folder Claude Code would
// keep it in.
function transcript(said: { at: number; text: string }[]): string {
  const projects = tempDir();
  mkdirSync(join(projects, '-tmp'));
  const lines = said.map(({ at, text }) => ({
    type: 'assistant',
    timestamp: new Date(at).toISOString(),
    message: { content: [{ type: 'text', text }] },
  }));
  writeFileSync(
    join(projects, '-tmp', `${AGENT.sessionId}.jsonl`),
    lines.map((line) => JSON.stringify(line)).join('\n'),
  );
  return projects;
}
