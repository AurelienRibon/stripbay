import { describe, expect, test } from 'bun:test';
import type { JournalEntry } from '../src/core/types';
import { cadence, journalLines, matchesQuery } from '../web/src/journal/lines';

describe('the Journal page', () => {
  test('heads each day once, the entries under it', () => {
    const at = new Date(2026, 10, 16, 15, 0).getTime();
    const lines = journalLines(
      [
        entry(1, new Date(2026, 10, 16, 14, 0)),
        entry(2, new Date(2026, 10, 16, 9, 0)),
        entry(3, new Date(2026, 10, 15, 18, 0)),
      ],
      at,
    );
    expect(lines.map((line) => ('entry' in line ? line.entry.id : line.heading))).toEqual([
      'Today',
      1,
      2,
      'Yesterday',
      3,
    ]);
  });

  test('finds an entry by any word of its title, source, ticket or output', () => {
    const fetchFailed = { ...entry(1, new Date()), detail: 'fatal: unable to access github.com', ticketId: 'DOCK-106' };
    expect(matchesQuery(fetchFailed, '')).toBe(true);
    expect(matchesQuery(fetchFailed, 'dock-106 GITHUB')).toBe(true);
    expect(matchesQuery(fetchFailed, 'update')).toBe(true);
    expect(matchesQuery(fetchFailed, 'stoic')).toBe(false);
  });

  test('says how often a loop runs', () => {
    expect([5000, 60_000, 120_000, 3_600_000].map(cadence)).toEqual([
      'every 5 s',
      'every minute',
      'every 2 min',
      'every hour',
    ]);
  });
});

function entry(id: number, at: Date): JournalEntry {
  const iso = at.toISOString();
  return {
    id,
    source: 'update',
    kind: 'action',
    title: `Entry ${id}`,
    detail: '',
    ticketId: null,
    ticketTitle: null,
    count: 1,
    firstAt: iso,
    at: iso,
  };
}
