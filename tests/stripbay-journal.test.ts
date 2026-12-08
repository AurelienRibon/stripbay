import { describe, expect, test } from 'bun:test';
import { homedir } from 'node:os';
import { USER } from '../src/core/context';
import {
  failureDetail,
  getJournalEntry,
  homePath,
  journalSignature,
  listJournal,
  recordJournal,
} from '../src/core/stripbay-journal';
import { StripbayError } from '../src/core/errors';
import { createTicket, deleteTicket } from '../src/core/tickets';
import { testStore } from './helpers';

const ALL = { limit: 100 };

describe('stripbay journal', () => {
  test('lists the latest first, with the title of the ticket concerned', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'Chart flickers' }, USER);
    recordJournal(store, { source: 'update', kind: 'action', title: 'Restarted' }, '2026-11-16T10:00:00.000Z');
    recordJournal(
      store,
      { source: 'agents', kind: 'action', title: 'Launched', ticketId: id },
      '2026-11-16T11:00:00.000Z',
    );
    expect(listJournal(store, ALL)).toMatchObject([
      { source: 'agents', title: 'Launched', ticketId: id, ticketTitle: 'Chart flickers', count: 1 },
      { source: 'update', title: 'Restarted', ticketId: null, ticketTitle: null },
    ]);
  });

  test('counts a problem repeated with nothing else from its source in between, and brings it up to now', () => {
    const store = testStore();
    const fetchFailed = { source: 'prs', kind: 'problem', title: 'PR #7 not read: HTTP 502' } as const;
    recordJournal(store, { ...fetchFailed, detail: 'first' }, '2026-11-16T10:00:00.000Z');
    recordJournal(store, { source: 'update', kind: 'action', title: 'Restarted' }, '2026-11-16T10:01:00.000Z');
    recordJournal(store, { ...fetchFailed, detail: 'second' }, '2026-11-16T10:02:00.000Z');
    expect(listJournal(store, ALL)).toMatchObject([
      { title: fetchFailed.title, count: 2, firstAt: '2026-11-16T10:00:00.000Z', at: '2026-11-16T10:02:00.000Z' },
      { title: 'Restarted' },
    ]);
    expect(listJournal(store, ALL)[0]?.detail).toBe('second');
  });

  test('keeps a problem apart once its source said something else, and never counts actions', () => {
    const store = testStore();
    const blocked = { source: 'update', kind: 'problem', title: 'Update blocked' } as const;
    const restarted = { source: 'update', kind: 'action', title: 'Restarted' } as const;
    for (const note of [blocked, restarted, blocked, restarted, restarted]) recordJournal(store, note);
    expect(listJournal(store, ALL).map((entry) => entry.count)).toEqual([1, 1, 1, 1, 1]);
  });

  test('filters problems, a source and what happened since a time', () => {
    const store = testStore();
    recordJournal(store, { source: 'update', kind: 'problem', title: 'Old' }, '2026-11-16T09:00:00.000Z');
    recordJournal(store, { source: 'update', kind: 'action', title: 'Action' }, '2026-11-16T10:00:00.000Z');
    recordJournal(store, { source: 'prs', kind: 'problem', title: 'Recent' }, '2026-11-16T11:00:00.000Z');
    const titles = (filter: Parameters<typeof listJournal>[1]) => listJournal(store, filter).map((e) => e.title);
    expect(titles({ ...ALL, problemsOnly: true })).toEqual(['Recent', 'Old']);
    expect(titles({ ...ALL, source: 'update' })).toEqual(['Action', 'Old']);
    expect(titles({ ...ALL, since: '2026-11-16T10:00:00.000Z' })).toEqual(['Recent', 'Action']);
    expect(titles({ limit: 1 })).toEqual(['Recent']);
  });

  test('lets entries older than 14 days go', () => {
    const store = testStore();
    recordJournal(store, { source: 'backup', kind: 'action', title: 'Old' }, '2026-11-01T09:00:00.000Z');
    recordJournal(store, { source: 'backup', kind: 'action', title: 'Kept' }, '2026-11-02T10:00:00.000Z');
    recordJournal(store, { source: 'backup', kind: 'action', title: 'New' }, '2026-11-16T10:00:00.000Z');
    expect(listJournal(store, ALL).map((entry) => entry.title)).toEqual(['New', 'Kept']);
  });

  test('keeps 5000 entries at most', () => {
    const store = testStore();
    store.db.run(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 5001)
       INSERT INTO stripbay_journal (source, kind, title, first_at, at)
       SELECT 'notify', 'action', 'Notified ' || i, strftime('%Y-%m-%dT%H:%M:%fZ', '2026-11-16', '+' || i || ' seconds'),
              strftime('%Y-%m-%dT%H:%M:%fZ', '2026-11-16', '+' || i || ' seconds') FROM n`,
    );
    recordJournal(store, { source: 'notify', kind: 'action', title: 'Latest' }, '2026-11-17T00:00:00.000Z');
    const left = listJournal(store, { limit: 10_000 });
    expect(left).toHaveLength(5000);
    expect([left[0]?.title, left.at(-1)?.title]).toEqual(['Latest', 'Notified 3']);
  });

  test('keeps an entry whose ticket is deleted, about no ticket, and one about a ticket that does not exist', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    recordJournal(store, { source: 'agents', kind: 'action', title: 'Launched', ticketId: id });
    recordJournal(store, { source: 'agents', kind: 'action', title: 'Stopped', ticketId: 'STORM-99' });
    deleteTicket(store, id, USER);
    expect(listJournal(store, ALL).map((entry) => entry.ticketId)).toEqual([null, null]);
  });

  test('finds an entry by id, and says when there is none', () => {
    const store = testStore();
    recordJournal(store, { source: 'server', kind: 'action', title: 'Started' });
    const entries = listJournal(store, ALL);
    expect([getJournalEntry(store, entries[0]?.id ?? 0)]).toEqual(entries);
    expect(() => getJournalEntry(store, 999)).toThrow('Journal entry #999 not found');
  });

  test('has a signature that changes when a problem is counted again', () => {
    const store = testStore();
    expect(journalSignature(store)).toBe('');
    const problem = { source: 'prs', kind: 'problem', title: 'Not read' } as const;
    recordJournal(store, problem, '2026-11-16T10:00:00.000Z');
    const first = journalSignature(store);
    recordJournal(store, problem, '2026-11-16T10:01:00.000Z');
    expect(journalSignature(store)).not.toBe(first);
  });

  test('tells a failure with all its tool said, and a folder from the home directory', () => {
    expect(failureDetail(new StripbayError('failed', 'git failed', 'fatal: no\nmore'))).toBe(
      'git failed\n\nfatal: no\nmore',
    );
    expect(failureDetail(new Error('plain'))).toBe('plain');
    expect(homePath(`${homedir()}/Dev/storm`)).toBe('~/Dev/storm');
    expect(homePath('/opt/x')).toBe('/opt/x');
  });
});
