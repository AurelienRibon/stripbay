import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import {
  createApp,
  deleteApp,
  getApp,
  inferApp,
  listApps,
  listAppsWithCounts,
  resolveApp,
  updateApp,
} from '../src/core/apps';
import { USER } from '../src/core/context';
import { openStore } from '../src/core/db';
import { createTicket, deleteTicket } from '../src/core/tickets';
import { tempDir, testStore } from './helpers';

describe('apps', () => {
  test('are found by key or prefix, case-insensitive', () => {
    const store = openStore(tempDir());
    createApp(store, { key: 'Air', name: 'AirBuilding', prefix: 'ab' });
    expect(getApp(store, 'air').prefix).toBe('AB');
    expect(getApp(store, 'AB').key).toBe('air');
    expect(getApp(store, 'ab').key).toBe('air');
    expect(() => getApp(store, 'nope')).toThrow('Unknown app "nope"');
  });

  test('reject duplicate keys or prefixes and invalid values', () => {
    const store = testStore();
    expect(() => createApp(store, { key: 'stoic', name: 'x', prefix: 'OTHER' })).toThrow('already uses');
    expect(() => createApp(store, { key: 'other', name: 'x', prefix: 'stoic' })).toThrow('already uses');
    expect(() => createApp(store, { key: 'b@d', name: 'x', prefix: 'B' })).toThrow('Invalid app key');
    expect(() => createApp(store, { key: 'ok', name: 'x', prefix: '1X' })).toThrow('Invalid prefix');
    expect(() => createApp(store, { key: 'ok', name: 'x', prefix: 'OK', color: 'red' })).toThrow('Invalid color');
  });

  test('are inferred from the cwd by longest matching path', () => {
    const root = realpathSync(tempDir());
    const inner = join(root, 'stoic', 'ui');
    mkdirSync(join(inner, 'src'), { recursive: true });
    const store = openStore(tempDir());
    createApp(store, { key: 'stoic', name: 'STOIC', prefix: 'STOIC', paths: [join(root, 'stoic')] });
    createApp(store, { key: 'ui', name: 'UI', prefix: 'UI', paths: [inner] });
    expect(inferApp(store, join(inner, 'src'))?.key).toBe('ui');
    expect(inferApp(store, join(root, 'stoic'))?.key).toBe('stoic');
    expect(inferApp(store, join(root, 'stoicism'))).toBeNull();
    expect(resolveApp(store, 'STOIC', root).key).toBe('stoic');
    expect(() => resolveApp(store, undefined, root)).toThrow('No app is registered');
  });

  test('edit replaces the path list and keeps the prefix', () => {
    const store = testStore();
    const updated = updateApp(store, 'stoic', { name: 'Stoic', paths: ['/a', '/b'], color: '#ABCDEF' });
    expect(updated).toMatchObject({ name: 'Stoic', prefix: 'STOIC', paths: ['/a', '/b'], color: '#abcdef' });
    expect(updateApp(store, 'stoic', { paths: ['/c'] }).paths).toEqual(['/c']);
  });

  test('are deleted only when they have no tickets', () => {
    const store = testStore();
    const ticket = createTicket(store, { app: 'stoic', title: 'a' }, USER);
    expect(() => deleteApp(store, 'stoic')).toThrow('still has tickets');
    expect(() => deleteApp(store, 'nope')).toThrow('Unknown app "nope"');
    deleteTicket(store, ticket.id);
    deleteApp(store, 'STOIC');
    expect(listApps(store)).toEqual([]);
  });

  test('are public unless created or edited as private', () => {
    const store = testStore();
    expect(getApp(store, 'stoic').private).toBe(false);
    expect(createApp(store, { key: 'diary', name: 'Diary', prefix: 'DIA', private: true }).private).toBe(true);
    expect(updateApp(store, 'stoic', { private: true }).private).toBe(true);
    expect(updateApp(store, 'stoic', { name: 'Stoic' }).private).toBe(true);
    expect(updateApp(store, 'diary', { private: false }).private).toBe(false);
    expect(listAppsWithCounts(store).map((app) => [app.key, app.private])).toEqual([
      ['diary', false],
      ['stoic', true],
    ]);
  });

  test('count tickets per status', () => {
    const store = testStore();
    createTicket(store, { app: 'stoic', title: 'a' }, USER);
    createTicket(store, { app: 'stoic', title: 'b', type: 'idea' }, USER);
    const [app] = listAppsWithCounts(store);
    expect(app?.counts).toMatchObject({ todo: 1, backlog: 1, doing: 0, done: 0 });
  });
});
