import { describe, expect, test } from 'bun:test';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../src/core/apps';
import { USER } from '../src/core/context';
import { listEvents } from '../src/core/events';
import { addEntry } from '../src/core/journal';
import {
  createTicket,
  deleteTicket,
  getTicket,
  getTicketDetail,
  listTickets,
  setStatus,
  updateTicket,
} from '../src/core/tickets';
import { agent, NO_LIVE, tempDir, testStore } from './helpers';

describe('tickets', () => {
  test('get sequential ids per app, case-insensitive on input', () => {
    const store = testStore();
    createApp(store, { key: 'luck', name: 'Luck', prefix: 'LUCK' });
    const ids = ['storm', 'storm', 'luck', 'STORM'].map((app) => createTicket(store, { app, title: 't' }, USER).id);
    expect(ids).toEqual(['STORM-1', 'STORM-2', 'LUCK-1', 'STORM-3']);
    expect(getTicket(store, 'storm-2').id).toBe('STORM-2');
    expect(() => getTicket(store, 'storm-9')).toThrow('Ticket STORM-9 not found');
  });

  test('have defaults, and ideas start in the backlog', () => {
    const store = testStore();
    const ticket = createTicket(store, { app: 'storm', title: '  Do it  ', tags: ['ui', ' ui ', ''] }, agent('s1'));
    expect(ticket).toMatchObject({ type: 'feature', priority: 'normal', status: 'todo', title: 'Do it', tags: ['ui'] });
    expect(ticket.createdBy).toBe('agent');
    expect(createTicket(store, { app: 'storm', title: 'x', type: 'idea' }, USER).status).toBe('backlog');
    const launched = { model: 'claude-opus-5-5', effort: 'high' } as const;
    const withAgent = { app: 'storm', title: 'y', type: 'idea', status: 'backlog', agent: launched } as const;
    expect(createTicket(store, withAgent, USER).status).toBe('todo');
    expect(() => createTicket(store, { app: 'storm', title: ' ' }, USER)).toThrow('Title must not be empty');
  });

  test('pasted as files alone, are named after them until the rewrite titles them', () => {
    const store = testStore();
    const png = (name: string) => ({ type: 'bytes', name, data: new Uint8Array(1), caption: '' }) as const;
    expect(createTicket(store, { app: 'storm', title: ' ' }, USER, [png('img1.png')]).title).toBe('Attached img1.png');
    const two = [png('img1.png'), { type: 'link', url: 'https://x.dev', label: '' } as const];
    expect(createTicket(store, { app: 'storm', title: '' }, USER, two).title).toBe('Attached 2 files');
  });

  test('journal their creation and every status change, and track closedAt', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    expect(setStatus(store, id, 'done', USER, 'shipped').closedAt).not.toBeNull();
    expect(setStatus(store, id, 'dropped', USER).closedAt).not.toBeNull();
    expect(setStatus(store, id, 'todo', USER).closedAt).toBeNull();
    setStatus(store, id, 'todo', USER);
    const events = getTicketDetail(store, id, NO_LIVE).events;
    expect(events.map((event) => [event.kind, event.title])).toEqual([
      ['system', 'Created'],
      ['system', 'Status: todo → done'],
      ['system', 'Status: done → dropped'],
      ['system', 'Status: dropped → todo'],
    ]);
    expect(events[1]?.body).toBe('shipped');
  });

  test('are listed by priority then most recent first, open only by default', () => {
    const store = testStore();
    createTicket(store, { app: 'storm', title: 'low', priority: 'low' }, USER);
    createTicket(store, { app: 'storm', title: 'normal' }, USER);
    createTicket(store, { app: 'storm', title: 'newer low', priority: 'low' }, USER);
    createTicket(store, { app: 'storm', title: 'urgent', priority: 'urgent', tags: ['ui'] }, USER);
    const closed = createTicket(store, { app: 'storm', title: 'closed', priority: 'urgent' }, USER);
    setStatus(store, closed.id, 'done', USER);
    const titles = (filter: Parameters<typeof listTickets>[1]) =>
      listTickets(store, filter, NO_LIVE).map((ticket) => ticket.title);
    expect(titles({ openOnly: true })).toEqual(['urgent', 'normal', 'newer low', 'low']);
    expect(titles({})).toEqual(['closed', 'urgent', 'normal', 'newer low', 'low']);
    expect(titles({ statuses: ['done'] })).toEqual(['closed']);
    expect(titles({ tag: 'ui' })).toEqual(['urgent']);
    expect(titles({ search: 'NORM' })).toEqual(['normal']);
    expect(titles({ type: 'bug' })).toEqual([]);
  });

  test('are listed by when they were closed: those closed since a time, never the open ones', () => {
    const store = testStore();
    createTicket(store, { app: 'storm', title: 'open' }, USER);
    const closed = createTicket(store, { app: 'storm', title: 'closed' }, USER);
    const { closedAt } = setStatus(store, closed.id, 'done', USER);
    const since = (closedSince: string) => listTickets(store, { closedSince }, NO_LIVE).map((ticket) => ticket.title);
    expect(since(closedAt ?? '')).toEqual(['closed']);
    expect(since(new Date(Date.now() + 60_000).toISOString())).toEqual([]);
  });

  test('search ignores case and accents beyond ASCII', () => {
    const store = testStore();
    createTicket(store, { app: 'storm', title: 'État des lieux' }, USER);
    createTicket(store, { app: 'storm', title: 'Other', body: 'Écran de démarrage' }, USER);
    const titles = (search: string) => listTickets(store, { search }, NO_LIVE).map((ticket) => ticket.title);
    expect(titles('état')).toEqual(['État des lieux']);
    expect(titles('ETAT')).toEqual(['État des lieux']);
    expect(titles('ecran DE')).toEqual(['Other']);
    expect(titles('storm-2')).toEqual(['Other']);
  });

  test('summaries count journal entries and artifacts', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    addEntry(
      store,
      id,
      { kind: 'progress', title: 'step', attachments: [{ type: 'link', url: 'https://x.dev', label: '' }] },
      USER,
    );
    const [summary] = listTickets(store, {}, NO_LIVE);
    expect(summary).toMatchObject({ eventCount: 1, artifactCount: 1, lastEvent: { kind: 'progress', title: 'step' } });
  });

  test('the last event of a summary skips system events', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    expect(listTickets(store, {}, NO_LIVE)[0]?.lastEvent).toBeNull();
    addEntry(store, id, { kind: 'question', title: 'Keep Safari 15?' }, USER);
    const [summary] = listTickets(store, {}, NO_LIVE);
    expect(summary).toMatchObject({ status: 'blocked', lastEvent: { kind: 'question', title: 'Keep Safari 15?' } });
  });

  test('update applies a patch, status included', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    const patch = { title: 'New', priority: 'high', tags: ['charts'], branch: 'fix/new', status: 'review' } as const;
    expect(updateTicket(store, id, { ...patch, tags: ['charts'] }, USER)).toMatchObject(patch);
    expect(updateTicket(store, id, { branch: null }, USER).branch).toBeNull();
  });

  test('delete removes the timeline and the artifact files', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    const file = join(tempDir(), 'shot.png');
    writeFileSync(file, 'png');
    addEntry(
      store,
      id,
      { kind: 'progress', title: 'p', attachments: [{ type: 'file', path: file, caption: '' }] },
      USER,
    );
    expect(existsSync(join(store.home, 'artifacts', id))).toBe(true);
    deleteTicket(store, id, USER);
    expect(existsSync(join(store.home, 'artifacts', id))).toBe(false);
    expect(store.db.query('SELECT count(*) AS n FROM events').get()).toEqual({ n: 0 });
  });

  test('carry only the tags of their app, and the timeline tells each change', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't', tags: ['UI'] }, USER);
    expect(getTicket(store, id).tags).toEqual(['ui']);
    expect(() => updateTicket(store, id, { tags: ['ui', 'made-up'] }, agent('s1'))).toThrow(
      'Unknown tag "made-up" for storm, its tags: ui, charts',
    );
    updateTicket(store, id, { tags: ['charts'] }, agent('s1'));
    updateTicket(store, id, { title: 'Same tags', tags: ['charts'] }, agent('s1'));
    expect(listEvents(store, id).map((event) => [event.author, event.title])).toEqual([
      ['user', 'Created'],
      ['agent', 'Tags: ui → charts'],
    ]);
    createApp(store, { key: 'luck', name: 'Luck', prefix: 'LUCK' });
    expect(() => createTicket(store, { app: 'luck', title: 't', tags: ['ui'] }, USER)).toThrow(
      'Unknown tag "ui" for luck, it has none yet',
    );
  });

  test('keep their tags in the order of the app, whatever order they come in', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't', tags: ['charts', 'ui'] }, USER);
    expect(getTicket(store, id).tags).toEqual(['ui', 'charts']);
    updateTicket(store, id, { tags: ['charts'] }, USER);
    expect(updateTicket(store, id, { tags: ['charts', 'ui'] }, USER).tags).toEqual(['ui', 'charts']);
    updateTicket(store, id, { tags: ['charts', 'ui'] }, USER);
    expect(listEvents(store, id).map((event) => event.title)).toEqual([
      'Created',
      'Tags: ui, charts → charts',
      'Tags: charts → ui, charts',
    ]);
  });
});
