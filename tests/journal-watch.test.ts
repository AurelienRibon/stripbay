import { describe, expect, test } from 'bun:test';
import { recordJournal } from '../src/core/stripbay-journal';
import type { ChangeHub } from '../src/server/changes';
import { watchJournal } from '../src/server/journal';
import { testStore } from './helpers';

describe('the journal watch', () => {
  test('tells the pages when a note is written or a problem counted again, and only then', async () => {
    const store = testStore();
    let told = 0;
    const hub: ChangeHub = { subscribe: () => () => {}, notify: () => void told++, stop: () => {} };
    const stop = watchJournal(store, hub, 5);
    try {
      await Bun.sleep(30);
      expect(told).toBe(0);
      const problem = { source: 'prs', kind: 'problem', title: 'Not read' } as const;
      recordJournal(store, problem, '2026-11-16T10:00:00.000Z');
      await Bun.sleep(30);
      expect(told).toBe(1);
      recordJournal(store, problem, '2026-11-16T10:01:00.000Z');
      await Bun.sleep(30);
      expect(told).toBe(2);
    } finally {
      stop();
    }
  });
});
