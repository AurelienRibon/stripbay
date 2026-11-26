import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { createApp } from '../src/core/apps';
import { artifactPath, type Attachment } from '../src/core/artifacts';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { moveTicket } from '../src/core/move';
import { linkPr } from '../src/core/prs';
import { createTicket, getTicket, getTicketDetail } from '../src/core/tickets';
import { agent, NO_LIVE, testStore } from './helpers';

describe('moving a ticket', () => {
  test('gives it the next id of the other app, with its timeline and files', () => {
    const store = testStore();
    createApp(store, { key: 'luck', name: 'Luck', prefix: 'LUCK', tags: ['ui'] });
    createTicket(store, { app: 'luck', title: 'first' }, USER);
    const { id } = createTicket(store, { app: 'storm', title: 'wrong app', tags: ['ui', 'charts'] }, USER, [png()]);
    addEntry(store, id, { kind: 'comment', title: 'a note' }, USER);

    const moved = moveTicket(store, id, 'luck', USER);
    expect(moved).toMatchObject({ id: 'LUCK-2', app: 'luck', seq: 2, title: 'wrong app', tags: ['ui'] });
    const detail = getTicketDetail(store, 'LUCK-2', NO_LIVE);
    expect(detail.events.map((event) => event.title)).toEqual([
      'Created',
      'a note',
      'Moved from STORM-1 (STORM)',
      'Tags: ui, charts → ui',
    ]);
    const artifact = detail.events[0]?.artifacts[0];
    expect(artifact?.url).toStartWith('/artifacts/LUCK-2/');
    expect(artifact && existsSync(artifactPath(store.home, artifact) ?? '')).toBe(true);
    expect(() => getTicket(store, id)).toThrow('Ticket STORM-1 not found');
    expect(createTicket(store, { app: 'storm', title: 'next' }, USER).id).toBe('STORM-2');
  });

  test('puts its tags in the order of the other app', () => {
    const store = testStore();
    createApp(store, { key: 'luck', name: 'Luck', prefix: 'LUCK', tags: ['charts', 'ui'] });
    const { id } = createTicket(store, { app: 'storm', title: 'wrong app', tags: ['ui', 'charts'] }, USER);

    const moved = moveTicket(store, id, 'luck', USER);
    expect(moved.tags).toEqual(['charts', 'ui']);
    expect(getTicketDetail(store, moved.id, NO_LIVE).events.map((event) => event.title)).toEqual([
      'Created',
      'Moved from STORM-1 (STORM)',
    ]);
  });

  test('only moves a ticket nobody worked on, to another app', () => {
    const store = testStore();
    createApp(store, { key: 'luck', name: 'Luck', prefix: 'LUCK' });
    const claimed = createTicket(store, { app: 'storm', title: 'claimed' }, USER).id;
    claimTicket(store, claimed, agent('s1'), NO_LIVE);
    const linked = createTicket(store, { app: 'storm', title: 'linked' }, USER).id;
    linkPr(store, linked, 'https://github.com/acme/storm/pull/7', USER, nowIso());

    expect(() => moveTicket(store, claimed, 'luck', USER)).toThrow('only a ticket nobody worked on moves');
    expect(() => moveTicket(store, linked, 'luck', USER)).toThrow('only a ticket nobody worked on moves');
    expect(() => moveTicket(store, linked, 'storm', USER)).toThrow('STORM-2 is already in STORM');
    expect(() => moveTicket(store, linked, 'nope', USER)).toThrow('Unknown app "nope"');
    expect(getTicket(store, claimed).app).toBe('storm');
    expect(createTicket(store, { app: 'luck', title: 'first' }, USER).id).toBe('LUCK-1');
  });
});

function png(): Attachment {
  return { type: 'bytes', name: 'shot.png', data: new Uint8Array([137, 80, 78, 71]), caption: '' };
}
