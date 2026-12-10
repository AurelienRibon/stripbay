import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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
import { artifactPath, type Attachment } from '../src/core/artifacts';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { nowIso, openStore } from '../src/core/db';
import { startListening } from '../src/core/listeners';
import { APP_COLORS } from '../src/core/palette';
import { TAG_COLORS } from '../src/core/tag-rules';
import { linkPr } from '../src/core/prs';
import { createTicket, deleteTicket, getTicket, getTicketDetail } from '../src/core/tickets';
import { agent, NO_LIVE, tempDir, testStore } from './helpers';

const PR = 'https://github.com/acme/storm/pull/7';

describe('apps', () => {
  test('are found by key or prefix, case-insensitive', () => {
    const store = openStore(tempDir());
    createApp(store, { key: 'Brick', name: 'Brickwise', prefix: 'bw' });
    expect(getApp(store, 'brick').prefix).toBe('BW');
    expect(getApp(store, 'BW').key).toBe('brick');
    expect(getApp(store, 'bw').key).toBe('brick');
    expect(() => getApp(store, 'nope')).toThrow('Unknown app "nope"');
  });

  test('reject duplicate keys or prefixes and invalid values', () => {
    const store = testStore();
    expect(() => createApp(store, { key: 'storm', name: 'x', prefix: 'OTHER' })).toThrow('already uses');
    expect(() => createApp(store, { key: 'other', name: 'x', prefix: 'storm' })).toThrow('already uses');
    expect(() => createApp(store, { key: 'b@d', name: 'x', prefix: 'B' })).toThrow('Invalid app key');
    expect(() => createApp(store, { key: 'ok', name: 'x', prefix: '1X' })).toThrow('Invalid prefix');
    // The web UI derives the key from the prefix: a bad prefix is reported as such.
    expect(() => createApp(store, { key: 'st oic', name: 'x', prefix: 'ST OIC' })).toThrow('Invalid prefix');
    expect(() => createApp(store, { key: 'ok', name: 'x', prefix: 'OK', color: 'red' })).toThrow('Invalid color');
  });

  test('without a color, take the palette color the other apps use least', () => {
    const store = openStore(tempDir());
    createApp(store, { key: 'a', name: 'A', prefix: 'A', color: APP_COLORS[0] });
    createApp(store, { key: 'b', name: 'B', prefix: 'B', color: APP_COLORS[2] });
    expect(createApp(store, { key: 'c', name: 'C', prefix: 'C' }).color).toBe(APP_COLORS[1]);
    expect(createApp(store, { key: 'd', name: 'D', prefix: 'D' }).color).toBe(APP_COLORS[3]);
    for (let n = 0; n < APP_COLORS.length - 4; n++) {
      createApp(store, { key: `x${n}`, name: 'X', prefix: `X${n}` });
    }
    expect(new Set(listApps(store).map((app) => app.color)).size).toBe(APP_COLORS.length);
    expect(createApp(store, { key: 'e', name: 'E', prefix: 'E' }).color).toBe(APP_COLORS[0]);
  });

  test('are inferred from the cwd by longest matching path', () => {
    const root = realpathSync(tempDir());
    const inner = join(root, 'storm', 'ui');
    mkdirSync(join(inner, 'src'), { recursive: true });
    const store = openStore(tempDir());
    createApp(store, { key: 'storm', name: 'STORM', prefix: 'STORM', paths: [join(root, 'storm')] });
    createApp(store, { key: 'ui', name: 'UI', prefix: 'UI', paths: [inner] });
    expect(inferApp(store, join(inner, 'src'))?.key).toBe('ui');
    expect(inferApp(store, join(root, 'storm'))?.key).toBe('storm');
    expect(inferApp(store, join(root, 'storms'))).toBeNull();
    expect(resolveApp(store, 'STORM', root).key).toBe('storm');
    expect(() => resolveApp(store, undefined, root)).toThrow('No app is registered');
  });

  test('edit replaces the path list and keeps the prefix', () => {
    const store = testStore();
    const [a, b, c] = [folder(), folder(), folder()];
    const updated = updateApp(store, 'storm', { name: 'Storm', paths: [a, b], color: '#ABCDEF' });
    expect(updated).toMatchObject({ name: 'Storm', prefix: 'STORM', paths: [a, b], color: '#abcdef' });
    expect(updateApp(store, 'storm', { paths: [c] }).paths).toEqual([c]);
  });

  test('refuse a folder that does not exist or is a file, and keep one they have that is gone', () => {
    const store = testStore();
    const missing = join(folder(), 'stom');
    const file = join(folder(), 'notes.md');
    writeFileSync(file, 'notes');
    const app = { key: 'luck', name: 'Luck', prefix: 'LUCK' };
    expect(() => createApp(store, { ...app, paths: [missing] })).toThrow(
      `No folder at ${missing}: create it first, or correct the path`,
    );
    expect(() => updateApp(store, 'storm', { paths: [file] })).toThrow(`${file} is a file: an app needs a folder`);
    const gone = folder();
    updateApp(store, 'storm', { paths: [gone] });
    rmSync(gone, { recursive: true });
    expect(updateApp(store, 'storm', { name: 'Storm', paths: [gone] }).paths).toEqual([gone]);
    expect(() => updateApp(store, 'storm', { paths: [gone, missing] })).toThrow(`No folder at ${missing}`);
  });

  test('renamed, take their tickets along, which answer to their former ids too', () => {
    const store = testStore();
    const first = createTicket(store, { app: 'storm', title: 'a' }, USER, [png('shot.png')]).id;
    createTicket(store, { app: 'storm', title: 'b' }, USER);
    linkPr(store, first, PR, USER, nowIso());
    claimTicket(store, first, agent('s1'), NO_LIVE);

    const renamed = updateApp(store, 'Storm', { key: 'pitch', prefix: 'stpi', name: 'STORM Pitch' });
    expect(renamed).toMatchObject({ key: 'pitch', prefix: 'STPI', name: 'STORM Pitch' });
    const detail = getTicketDetail(store, 'storm-1', NO_LIVE);
    expect(detail).toMatchObject({ id: 'STPI-1', app: 'pitch', status: 'doing' });
    expect(detail.prs.map((pr) => pr.url)).toEqual([PR]);
    expect(detail.sessions.map((session) => session.sessionId)).toEqual(['s1']);
    const artifact = detail.events[0]?.artifacts[0];
    expect(artifact && existsSync(artifactPath(store.home, artifact) ?? '')).toBe(true);
    expect(getTicket(store, 'STPI-2').title).toBe('b');
    expect(createTicket(store, { app: 'pitch', title: 'c' }, USER).id).toBe('STPI-3');
    expect(listAppsWithCounts(store, new Map())[0]).toMatchObject({ counts: { doing: 1 }, formerPrefixes: ['STORM'] });
  });

  test('keep a former prefix their tickets carried, and get it back on request', () => {
    const store = testStore();
    createTicket(store, { app: 'storm', title: 'a' }, USER);
    createApp(store, { key: 'live', name: 'STORM Live', prefix: 'STORMLIVE' });
    updateApp(store, 'live', { prefix: 'STLI' }); // no ticket carried STORMLIVE: it is free again
    expect(createApp(store, { key: 'big', name: 'Big', prefix: 'STORMLIVE' }).prefix).toBe('STORMLIVE');

    updateApp(store, 'storm', { prefix: 'ST' });
    expect(() => createApp(store, { key: 'other', name: 'x', prefix: 'STORM' })).toThrow('already uses');
    expect(() => updateApp(store, 'live', { prefix: 'STORM' })).toThrow('already uses');
    expect(() => updateApp(store, 'live', { key: 'storm', prefix: 'ST' })).toThrow('already uses');
    expect(() => updateApp(store, 'live', { key: 'B@d' })).toThrow('Invalid app key');

    updateApp(store, 'storm', { prefix: 'storm' });
    expect(getTicket(store, 'ST-1').id).toBe('STORM-1');
    expect(listAppsWithCounts(store, new Map()).find((app) => app.key === 'storm')?.formerPrefixes).toEqual(['ST']);
    expect(createApp(store, { key: 'other', name: 'x', prefix: 'TIC' }).prefix).toBe('TIC');
  });

  test('keep their prefix while an agent listens on one of their tickets', async () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 'a' }, USER);
    claimTicket(store, id, agent('s1'), NO_LIVE);
    startListening(store, [id], 's1', process.pid, nowIso());
    expect(() => updateApp(store, 'storm', { prefix: 'ST' })).toThrow('An agent listens on STORM-1');
    expect(updateApp(store, 'storm', { key: 'st', name: 'Storm' }).key).toBe('st');
    expect(getTicket(store, id).app).toBe('st');
  });

  test('are deleted only when they have no tickets', () => {
    const store = testStore();
    const ticket = createTicket(store, { app: 'storm', title: 'a' }, USER);
    expect(() => deleteApp(store, 'storm')).toThrow('still has tickets');
    expect(() => deleteApp(store, 'nope')).toThrow('Unknown app "nope"');
    deleteTicket(store, ticket.id, USER);
    deleteApp(store, 'STORM');
    expect(listApps(store)).toEqual([]);
  });

  test('are public unless created or edited as private', () => {
    const store = testStore();
    expect(getApp(store, 'storm').private).toBe(false);
    expect(createApp(store, { key: 'diary', name: 'Diary', prefix: 'DIA', private: true }).private).toBe(true);
    expect(updateApp(store, 'storm', { private: true }).private).toBe(true);
    expect(updateApp(store, 'storm', { name: 'Storm' }).private).toBe(true);
    expect(updateApp(store, 'diary', { private: false }).private).toBe(false);
    expect(listAppsWithCounts(store, new Map()).map((app) => [app.key, app.private])).toEqual([
      ['diary', false],
      ['storm', true],
    ]);
  });

  test('keep the instructions for their agents, which come with their tickets', () => {
    const store = openStore(tempDir());
    expect(createApp(store, { key: 'brick', name: 'Brick', prefix: 'BW' }).agentInstructions).toBe('');
    expect(updateApp(store, 'brick', { agentInstructions: '  Use bun.\n' }).agentInstructions).toBe('Use bun.');
    expect(updateApp(store, 'brick', { name: 'Brick 2' }).agentInstructions).toBe('Use bun.');
    const { id } = createTicket(store, { app: 'brick', title: 't' }, USER);
    expect(getTicketDetail(store, id, NO_LIVE).agentInstructions).toBe('Use bun.');
  });

  test('count tickets per status', () => {
    const store = testStore();
    createTicket(store, { app: 'storm', title: 'a' }, USER);
    createTicket(store, { app: 'storm', title: 'b', type: 'idea' }, USER);
    const [app] = listAppsWithCounts(store, new Map());
    expect(app?.counts).toMatchObject({ todo: 1, backlog: 1, doing: 0, done: 0 });
  });

  test('give each tag a color its siblings do not have, for good', () => {
    const store = openStore(tempDir());
    const created = createApp(store, { key: 'storm', name: 'STORM', prefix: 'STORM', tags: ['Ingest', 'health'] });
    expect(created.tags).toEqual([
      { name: 'ingest', color: TAG_COLORS[0] },
      { name: 'health', color: TAG_COLORS[1] },
    ]);
    const edited = updateApp(store, 'storm', { tags: [{ name: 'pitch' }, { name: 'health' }, { name: 'live' }] });
    expect(edited.tags).toEqual([
      { name: 'pitch', color: TAG_COLORS[0] },
      { name: 'health', color: TAG_COLORS[1] },
      { name: 'live', color: TAG_COLORS[2] },
    ]);
    expect(getApp(store, 'storm').tags).toEqual(edited.tags);
    expect(() => updateApp(store, 'storm', { tags: [{ name: 'two words' }] })).toThrow('Invalid tag "two words"');
    expect(() => updateApp(store, 'storm', { tags: [{ name: 'none' }] })).toThrow('Invalid tag "none"');
  });

  test('rename a tag on its tickets, keeping its color, and take a removed one off them', () => {
    const store = openStore(tempDir());
    createApp(store, { key: 'storm', name: 'STORM', prefix: 'STORM', tags: ['ingest', 'pitch', 'live'] });
    const { id } = createTicket(store, { app: 'storm', title: 't', tags: ['ingest', 'pitch'] }, USER);
    const untouched = createTicket(store, { app: 'storm', title: 'u', tags: ['live'] }, USER);
    expect(listAppsWithCounts(store, new Map())[0]?.tagCounts).toEqual({ ingest: 1, pitch: 1, live: 1 });

    const edits = [
      { name: 'Intake', from: 'ingest' },
      { name: 'live', from: 'live' },
    ];
    expect(updateApp(store, 'storm', { tags: edits }).tags).toEqual([
      { name: 'intake', color: TAG_COLORS[0] },
      { name: 'live', color: TAG_COLORS[2] },
    ]);
    expect(getTicket(store, id).tags).toEqual(['intake']);
    expect(getTicketDetail(store, id, NO_LIVE).events.at(-1)).toMatchObject({
      title: 'Tags: ingest, pitch → intake',
      body: 'Removed from the tags of the app',
      author: 'user',
    });
    expect(getTicketDetail(store, untouched.id, NO_LIVE).events).toHaveLength(1);

    updateApp(store, 'storm', { tags: [{ name: 'feed', from: 'intake' }, { name: 'live' }] });
    expect(getTicketDetail(store, id, NO_LIVE).events.at(-1)).toMatchObject({
      title: 'Tags: intake → feed',
      body: 'Renamed in the tags of the app',
    });
  });

  test('reorder the tags of their tickets with theirs, quietly', () => {
    const store = openStore(tempDir());
    createApp(store, { key: 'storm', name: 'STORM', prefix: 'STORM', tags: ['ingest', 'pitch', 'live'] });
    const { id, updatedAt } = createTicket(store, { app: 'storm', title: 't', tags: ['pitch', 'ingest'] }, USER);
    expect(getTicket(store, id).tags).toEqual(['ingest', 'pitch']);

    updateApp(store, 'storm', { tags: [{ name: 'live' }, { name: 'pitch' }, { name: 'ingest' }] });
    expect(getTicket(store, id)).toMatchObject({ tags: ['pitch', 'ingest'], updatedAt });
    expect(getTicketDetail(store, id, NO_LIVE).events).toHaveLength(1);
  });

  test('know their repository from the pull request linked last', () => {
    const store = testStore();
    createApp(store, { key: 'other', name: 'Other', prefix: 'OT' });
    const pullsUrl = (key: string) => listAppsWithCounts(store, new Map()).find((app) => app.key === key)?.pullsUrl;
    expect(pullsUrl('storm')).toBeNull();

    const { id } = createTicket(store, { app: 'storm', title: 'a' }, USER);
    linkPr(store, id, 'https://github.com/old/storm/pull/1', USER, '2026-01-01T00:00:00Z');
    linkPr(store, id, 'https://github.com/Acme/Storm/pull/9', USER, '2026-02-01T00:00:00Z');
    expect(pullsUrl('storm')).toBe('https://github.com/acme/storm/pull');
    expect(pullsUrl('other')).toBeNull();
  });
});

function png(name: string): Attachment {
  return { type: 'bytes', name, data: new Uint8Array([137, 80, 78, 71]), caption: '' };
}

// A folder of its own, as an app stores it: symlinks resolved.
function folder(): string {
  return realpathSync(tempDir());
}
