import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, readFileSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { opensInTab } from '../src/core/artifact-rules';
import { artifactKind, artifactPath, artifactStorage } from '../src/core/artifacts';
import { claimTicket } from '../src/core/claim';
import { USER } from '../src/core/context';
import { addEntry } from '../src/core/journal';
import { formatTicketDetail } from '../src/core/ticket-text';
import { createTicket, getTicket, getTicketDetail, setStatus } from '../src/core/tickets';
import { agent, NO_LIVE, tempDir, testStore } from './helpers';

describe('journal', () => {
  test('a question blocks the ticket, a summary moves it to review', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    setStatus(store, id, 'doing', USER);
    addEntry(store, id, { kind: 'question', title: 'Dark mode too?' }, agent('s1'));
    expect(getTicket(store, id).status).toBe('blocked');
    addEntry(store, id, { kind: 'comment', title: 'Yes' }, USER);
    expect(getTicket(store, id).status).toBe('blocked');
    addEntry(store, id, { kind: 'summary', title: 'Fixed' }, agent('s1'));
    expect(getTicket(store, id).status).toBe('review');
  });

  test('keeps the files given with a new ticket on its creation, listed even when the timeline is cut', () => {
    const store = testStore();
    const shot = {
      type: 'bytes' as const,
      name: 'Screenshot 1.png',
      data: new TextEncoder().encode('png'),
      caption: '',
    };
    const { id } = createTicket(store, { app: 'storm', title: 'Chart glitch' }, USER, [shot]);
    addEntry(store, id, { kind: 'comment', title: 'On phones only' }, USER);

    const detail = getTicketDetail(store, id, NO_LIVE);
    const [given] = detail.events[0]?.artifacts ?? [];
    expect(given).toMatchObject({ kind: 'image', name: 'Screenshot 1.png', size: 3 });
    const line = `artifact: Screenshot 1.png (image) → ${given && artifactPath(store.home, given)}`;
    expect(formatTicketDetail(detail, store.home, 'all').split('\n')).toContain(line);
    expect(formatTicketDetail(detail, store.home, 1).split('\n')).toContain(line);

    const missing = { type: 'file' as const, path: join(tempDir(), 'nope.png'), caption: '' };
    expect(() => createTicket(store, { app: 'storm', title: 'Not created' }, USER, [missing])).toThrow('Cannot attach');
    expect(() => getTicket(store, 'STORM-2')).toThrow();
  });

  test('rejects system events and empty titles', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    expect(() => addEntry(store, id, { kind: 'system', title: 'x' }, USER)).toThrow('System events');
    expect(() => addEntry(store, id, { kind: 'progress', title: '' }, USER)).toThrow('Title must not be empty');
  });

  test('copies attached files with collision-free names and records them', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    const dirA = tempDir();
    const dirB = tempDir();
    writeFileSync(join(dirA, 'repro shot.png'), 'first');
    writeFileSync(join(dirB, 'repro shot.png'), 'second');
    writeFileSync(join(dirA, 'report.HTML'), '<h1>r</h1>');
    const event = addEntry(
      store,
      id,
      {
        kind: 'progress',
        title: 'Reproduced',
        attachments: [
          { type: 'file', path: join(dirA, 'repro shot.png'), caption: 'before' },
          { type: 'file', path: join(dirB, 'repro shot.png'), caption: '' },
          { type: 'file', path: join(dirA, 'report.HTML'), caption: '' },
          { type: 'bytes', name: '../../evil.mp4', data: new Uint8Array([1, 2, 3]), caption: '' },
          { type: 'link', url: 'https://github.com/x/y/pull/1', label: 'PR' },
        ],
      },
      USER,
    );
    expect(readdirSync(join(store.home, 'artifacts', id)).sort()).toEqual([
      `${event.id}-evil.mp4`,
      `${event.id}-report.HTML`,
      `${event.id}-repro_shot-2.png`,
      `${event.id}-repro_shot.png`,
    ]);
    const [first, second, report, video, link] = event.artifacts;
    expect(first).toMatchObject({
      kind: 'image',
      name: 'repro shot.png',
      caption: 'before',
      mime: 'image/png',
      size: 5,
    });
    expect(first?.url).toBe(`/artifacts/${id}/${event.id}-repro_shot.png`);
    expect(first && artifactPath(store.home, first)).toBe(
      join(store.home, 'artifacts', id, `${event.id}-repro_shot.png`),
    );
    expect(second && readFileSync(artifactPath(store.home, second) ?? '', 'utf8')).toBe('second');
    expect(report?.kind).toBe('html');
    expect(video).toMatchObject({ kind: 'video', name: '../../evil.mp4', size: 3 });
    expect(link).toMatchObject({ kind: 'link', name: 'PR', url: 'https://github.com/x/y/pull/1', size: null });
  });

  test('keeps the extension of names without any Latin letter', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    const data = new Uint8Array([60, 112, 62]);
    const event = addEntry(
      store,
      id,
      { kind: 'progress', title: 'Report', attachments: [{ type: 'bytes', name: 'レポート.html', data, caption: '' }] },
      USER,
    );
    expect(event.artifacts[0]).toMatchObject({
      kind: 'html',
      name: 'レポート.html',
      mime: 'text/html;charset=utf-8',
      url: `/artifacts/${id}/${event.id}-file.html`,
    });
  });

  test('attaches a folder whole, opening at its index.html', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    const site = join(tempDir(), 'comparison site');
    const files = {
      'index.html': '<script src="data.js"></script>',
      'data.js': 'window.D = 1;',
      'shots/a b.png': 'png',
    };
    mkdirSync(join(site, 'shots'), { recursive: true });
    for (const [path, content] of Object.entries(files)) writeFileSync(join(site, path), content);
    const attachment = { type: 'file' as const, path: site, caption: 'six ways' };
    const event = addEntry(store, id, { kind: 'progress', title: 'Prototypes', attachments: [attachment] }, USER);
    const [report] = event.artifacts;
    expect(report).toMatchObject({
      kind: 'html',
      name: 'comparison site',
      caption: 'six ways',
      mime: 'text/html;charset=utf-8',
      size: Object.values(files).join('').length,
      url: `/artifacts/${id}/${event.id}-comparison_site/index.html`,
    });
    const stored = join(store.home, 'artifacts', id, `${event.id}-comparison_site`);
    expect(report && artifactStorage(store.home, report)).toBe(stored);
    expect(report && artifactPath(store.home, report)).toBe(join(stored, 'index.html'));
    expect(readFileSync(join(stored, 'shots', 'a b.png'), 'utf8')).toBe('png');
  });

  test('refuses a folder with no index.html to open at, or as big as a project', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    const site = tempDir();
    writeFileSync(join(site, 'page.html'), '<h1>1</h1>');
    const attach = () =>
      addEntry(
        store,
        id,
        { kind: 'progress', title: 'p', attachments: [{ type: 'file', path: site, caption: '' }] },
        USER,
      );
    expect(attach).toThrow('it has no index.html to open at');
    writeFileSync(join(site, 'index.html'), '<h1>1</h1>');
    mkdirSync(join(site, 'node_modules'));
    writeFileSync(join(site, 'node_modules', 'big.bin'), '');
    truncateSync(join(site, 'node_modules', 'big.bin'), 51 * 1024 * 1024);
    expect(attach).toThrow('over 50 MB');
    expect(existsSync(join(store.home, 'artifacts', id))).toBe(false);
  });

  test('writes nothing when an attachment is missing or a link is not http', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    const missing = { type: 'file' as const, path: '/nope/x.png', caption: '' };
    expect(() => addEntry(store, id, { kind: 'progress', title: 'p', attachments: [missing] }, USER)).toThrow(
      'Cannot attach /nope/x.png',
    );
    const bad = { type: 'link' as const, url: 'javascript:alert(1)', label: '' };
    expect(() => addEntry(store, id, { kind: 'progress', title: 'p', attachments: [bad] }, USER)).toThrow(
      'Invalid link',
    );
    expect(getTicketDetail(store, id, NO_LIVE).events).toHaveLength(1);
    expect(existsSync(join(store.home, 'artifacts', id))).toBe(false);
  });

  test('agent entries track the session, and the claiming session its feature branch', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    claimTicket(store, id, agent('s1', 'main'), NO_LIVE);
    expect(getTicket(store, id).branch).toBeNull();
    addEntry(store, id, { kind: 'progress', title: 'on branch' }, agent('s1', 'fix/x'));
    expect(getTicket(store, id).branch).toBe('fix/x');
    addEntry(store, id, { kind: 'comment', title: 'from elsewhere' }, agent('s2', 'other/work'));
    expect(getTicket(store, id).branch).toBe('fix/x');
    addEntry(store, id, { kind: 'summary', title: 'done' }, agent('s1', 'fix/y'));
    expect(getTicket(store, id)).toMatchObject({ status: 'review', branch: 'fix/y' });
    const sessions = getTicketDetail(store, id, NO_LIVE).sessions;
    expect(sessions.find((session) => session.sessionId === 's1')).toMatchObject({ branch: 'fix/y', cwd: '/tmp' });
  });

  test("a session that only comments is not one of the ticket's agents", () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    claimTicket(store, id, agent('s1', 'fix/x'), NO_LIVE);
    addEntry(store, id, { kind: 'comment', title: 'from elsewhere' }, agent('s2', 'other/work'));
    expect(getTicketDetail(store, id, NO_LIVE).sessions.map((session) => session.sessionId)).toEqual(['s1']);
  });

  test('a stored file takes its type from its content: any text is plain text, a binary keeps its own', () => {
    const store = testStore();
    const { id } = createTicket(store, { app: 'storm', title: 't' }, USER);
    const text = (body: string) => new TextEncoder().encode(body);
    const files = [
      { name: 'run.py', data: text('print("été")\n') },
      { name: 'notes.md', data: text('# Notes') },
      { name: 'cut.jsonl', data: Buffer.from(`${'a'.repeat(8191)}é`) }, // the é straddles the 8 KB read
      { name: 'dump.py', data: new Uint8Array([112, 0, 1]) },
      { name: 'sources.tgz', data: new Uint8Array([0x1f, 0x8b, 8, 0]) },
      { name: 'plan.pdf', data: text('%PDF-1.7') },
    ];
    const attachments = files.map(({ name, data }) => ({ type: 'bytes' as const, name, data, caption: '' }));
    const event = addEntry(store, id, { kind: 'progress', title: 'Files', attachments }, USER);
    expect(event.artifacts.map((artifact) => artifact.mime)).toEqual([
      'text/plain;charset=utf-8',
      'text/plain;charset=utf-8',
      'text/plain;charset=utf-8',
      'application/octet-stream',
      'application/octet-stream',
      'application/pdf',
    ]);
    expect(event.artifacts.map((artifact) => opensInTab(artifact.mime))).toEqual([
      true,
      true,
      true,
      false,
      false,
      true,
    ]);
  });

  test('a browser tab shows text, JSON, PDFs and media, not archives', () => {
    const shown = ['text/plain;charset=utf-8', 'application/json;charset=utf-8', 'application/pdf', 'audio/mpeg'];
    expect(shown.map(opensInTab)).toEqual([true, true, true, true]);
    const downloaded = ['application/gzip', 'application/octet-stream', 'text/csv', 'application/jsonl', null];
    expect(downloaded.map(opensInTab)).toEqual([false, false, false, false, false]);
  });

  test('artifact kinds come from the extension', () => {
    expect(['a.PNG', 'b.avif', 'c.mov', 'd.htm', 'e.pdf', 'f'].map(artifactKind)).toEqual([
      'image',
      'image',
      'video',
      'html',
      'file',
      'file',
    ]);
  });
});
