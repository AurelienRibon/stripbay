import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { backupToday } from '../src/core/backup';
import { USER } from '../src/core/context';
import { createTicket } from '../src/core/tickets';
import { testStore } from './helpers';

describe('daily backup', () => {
  test('writes a readable snapshot once a day', () => {
    const store = testStore();
    createTicket(store, { app: 'storm', title: 'Kept safe' }, USER);
    const day = new Date(2026, 10, 11, 9, 30);

    const path = backupToday(store, day);
    expect(path).toBe(join(store.home, 'backups', 'stripbay-2026-11-11.db'));
    createTicket(store, { app: 'storm', title: 'After the backup' }, USER);
    expect(backupToday(store, new Date(2026, 10, 11, 23, 59))).toBeNull();

    const copy = new Database(path ?? '', { readonly: true });
    expect(copy.query<{ title: string }, []>('SELECT title FROM tickets').all()).toEqual([{ title: 'Kept safe' }]);
    copy.close();
  });

  test('keeps the 7 most recent snapshots and nothing else is touched', () => {
    const store = testStore();
    const dir = join(store.home, 'backups');
    mkdirSync(dir);
    for (let day = 1; day <= 8; day++) writeFileSync(join(dir, `stripbay-2026-10-0${day}.db`), '');
    writeFileSync(join(dir, 'notes.txt'), '');

    backupToday(store, new Date(2026, 10, 11));

    expect(readdirSync(dir).sort()).toEqual([
      'notes.txt',
      'stripbay-2026-10-03.db',
      'stripbay-2026-10-04.db',
      'stripbay-2026-10-05.db',
      'stripbay-2026-10-06.db',
      'stripbay-2026-10-07.db',
      'stripbay-2026-10-08.db',
      'stripbay-2026-11-11.db',
    ]);
  });
});
