import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { envFileValue } from '../src/core/config';
import { USER } from '../src/core/context';
import { listEvents } from '../src/core/events';
import { applyRewrite } from '../src/core/rewrite';
import { createTicket, deleteTicket, getTicket, updateTicket } from '../src/core/tickets';
import { tempDir, testStore } from './helpers';

const REWRITE = { title: ' Chart switch glitches on phones ', body: 'Switching tabs replays the transition.\n' };

describe('quick add rewrite', () => {
  test('replaces the typed line and keeps it in the timeline', () => {
    const store = testStore();
    const typed = createTicket(store, { app: 'stoic', title: 'chart glitches when switching tabs on phone' }, USER);
    expect(applyRewrite(store, typed, REWRITE)).toBe(true);
    expect(getTicket(store, typed.id)).toMatchObject({
      title: 'Chart switch glitches on phones',
      body: 'Switching tabs replays the transition.',
    });
    expect(listEvents(store, typed.id).at(-1)).toMatchObject({ kind: 'system', author: 'user', body: typed.title });
  });

  test('leaves a ticket that changed or went away meanwhile', () => {
    const store = testStore();
    const renamed = createTicket(store, { app: 'stoic', title: 'a' }, USER);
    updateTicket(store, renamed.id, { title: 'Renamed by hand' }, USER);
    expect(applyRewrite(store, renamed, REWRITE)).toBe(false);
    expect(getTicket(store, renamed.id).title).toBe('Renamed by hand');

    const described = createTicket(store, { app: 'stoic', title: 'b' }, USER);
    updateTicket(store, described.id, { body: 'Written by hand' }, USER);
    expect(applyRewrite(store, described, REWRITE)).toBe(false);

    const deleted = createTicket(store, { app: 'stoic', title: 'c' }, USER);
    deleteTicket(store, deleted.id);
    expect(applyRewrite(store, deleted, REWRITE)).toBe(false);
  });

  test('ignores a rewrite that is empty, too long or says nothing new', () => {
    const store = testStore();
    const typed = createTicket(store, { app: 'stoic', title: 'Fix the typo in the README' }, USER);
    expect(applyRewrite(store, typed, { title: '  ', body: 'x' })).toBe(false);
    expect(applyRewrite(store, typed, { title: 'x'.repeat(121), body: 'x' })).toBe(false);
    expect(applyRewrite(store, typed, { title: typed.title, body: '' })).toBe(false);
    expect(listEvents(store, typed.id)).toHaveLength(1);
  });
});

describe('.env file', () => {
  test('gives the value of a name, without quotes or the export keyword', () => {
    const path = join(tempDir(), '.env');
    writeFileSync(path, '# keys\nOTHER=1\nexport ANTHROPIC_API_KEY = "sk-ant-123"\nEMPTY=\n');
    expect(envFileValue(path, 'ANTHROPIC_API_KEY')).toBe('sk-ant-123');
    expect(envFileValue(path, 'OTHER')).toBe('1');
    expect(envFileValue(path, 'EMPTY')).toBeNull();
    expect(envFileValue(path, 'MISSING')).toBeNull();
    expect(envFileValue(join(tempDir(), '.env'), 'OTHER')).toBeNull();
  });
});
