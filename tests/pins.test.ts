import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { deleteApp, updateApp } from '../src/core/apps';
import { artifactPath, getArtifact, thumbnailPath, type Attachment } from '../src/core/artifacts';
import { USER } from '../src/core/context';
import type { Store } from '../src/core/db';
import { addEntry } from '../src/core/journal';
import { appPins, pinArtifact, pinPath, renamePin, unpin } from '../src/core/pins';
import { pinTitle } from '../src/core/pin-rules';
import { createTicket, deleteTicket } from '../src/core/tickets';
import type { Artifact } from '../src/core/types';
import { testStore } from './helpers';

describe('pins', () => {
  test('keep a copy of an artifact on the page of its app, the latest first, once each', () => {
    const store = testStore();
    const report = attach(store, 'STORM-1', html('report.html', 'Benchmark'));
    const link = attach(store, 'STORM-1', prLink());
    const pinned = pinArtifact(store, report.id);
    expect(pinned).toMatchObject({
      app: 'storm',
      ticketId: 'STORM-1',
      artifactId: report.id,
      kind: 'html',
      name: 'report.html',
      caption: 'Benchmark',
      url: '/pins/storm/report.html',
      mime: report.mime,
      size: report.size,
    });
    expect(pinPath(store.home, pinned)).toBe(join(store.home, 'pins', 'storm', 'report.html'));
    expect(readFileSync(pinPath(store.home, pinned) ?? '', 'utf8')).toBe('<h1>Benchmark</h1>');
    expect(getArtifact(store, report.id).pinId).toBe(pinned.id);

    const pinnedLink = pinArtifact(store, link.id);
    expect(pinnedLink).toMatchObject({ kind: 'link', url: link.url, name: 'PR', size: null });
    expect(pinPath(store.home, pinnedLink)).toBeNull();
    expect(pinArtifact(store, report.id).id).toBe(pinned.id);
    expect(appPins(store, 'storm').map((pin) => pin.id)).toEqual([pinnedLink.id, pinned.id]);
  });

  test('name copies of the same name apart', () => {
    const store = testStore();
    const first = attach(store, 'STORM-1', html('report.html', 'v1'));
    const second = attach(store, 'STORM-2', html('report.html', 'v2'));
    const urls = [first, second].map((artifact) => pinArtifact(store, artifact.id).url);
    expect(urls).toEqual(['/pins/storm/report.html', '/pins/storm/report-2.html']);
  });

  test('take a name of their own, and give it back once it is emptied', () => {
    const store = testStore();
    const report = attach(store, 'STORM-1', html('report.html', 'Benchmark'));
    const pinned = pinArtifact(store, report.id);
    expect(pinned.title).toBeNull();
    expect(pinTitle(pinned)).toBe('Benchmark');

    const renamed = renamePin(store, pinned.id, '  Datasheet,\n section 9 ');
    expect(renamed).toMatchObject({ title: 'Datasheet, section 9', caption: 'Benchmark', name: 'report.html' });
    expect(pinTitle(renamed)).toBe('Datasheet, section 9');
    expect(appPins(store, 'storm')).toEqual([renamed]);
    expect(getArtifact(store, report.id).caption).toBe('Benchmark');

    expect(renamePin(store, pinned.id, ' ').title).toBeNull();
    renamePin(store, pinned.id, 'Datasheet');
    expect(renamePin(store, pinned.id, 'Benchmark').title).toBeNull();
    expect(() => renamePin(store, 99999, 'x')).toThrow('Pin 99999 not found');
  });

  test('unpinning deletes the copy and its thumbnail, never the original', () => {
    const store = testStore();
    const report = attach(store, 'STORM-1', html('report.html', 'Benchmark'));
    const pinned = pinArtifact(store, report.id);
    const thumbnail = thumbnailPath(pinPath(store.home, pinned) ?? '');
    mkdirSync(dirname(thumbnail), { recursive: true });
    writeFileSync(thumbnail, 'small');
    unpin(store, pinned.id);
    expect(existsSync(pinPath(store.home, pinned) ?? '')).toBe(false);
    expect(existsSync(thumbnail)).toBe(false);
    expect(appPins(store, 'storm')).toEqual([]);
    expect(getArtifact(store, report.id).pinId).toBeNull();
    expect(existsSync(artifactPath(store.home, report) ?? '')).toBe(true);
    expect(() => unpin(store, pinned.id)).toThrow(`Pin ${pinned.id} not found`);
  });

  test('outlive their ticket', () => {
    const store = testStore();
    const report = attach(store, 'STORM-1', html('report.html', 'Benchmark'));
    const pinned = pinArtifact(store, report.id);
    deleteTicket(store, 'STORM-1', USER);
    expect(appPins(store, 'storm')).toEqual([{ ...pinned, ticketId: null, artifactId: null }]);
    expect(existsSync(pinPath(store.home, pinned) ?? '')).toBe(true);
  });

  test('follow their app renamed, and go with it once it is deleted', () => {
    const store = testStore();
    const report = attach(store, 'STORM-1', html('report.html', 'Benchmark'));
    pinArtifact(store, report.id);
    updateApp(store, 'storm', { key: 'pitch', prefix: 'PITCH' });
    expect(appPins(store, 'pitch')).toMatchObject([
      { app: 'pitch', ticketId: 'PITCH-1', url: '/pins/pitch/report.html' },
    ]);
    expect(readFileSync(join(store.home, 'pins', 'pitch', 'report.html'), 'utf8')).toBe('<h1>Benchmark</h1>');

    deleteTicket(store, 'PITCH-1', USER);
    deleteApp(store, 'pitch');
    expect(appPins(store, 'pitch')).toEqual([]);
    expect(existsSync(join(store.home, 'pins', 'pitch'))).toBe(false);
  });
});

// Attaches the file to a new entry of the ticket, created when missing, and returns its artifact.
function attach(store: Store, ticketId: string, attachment: Attachment): Artifact {
  while (!existsTicket(store, ticketId)) createTicket(store, { app: 'storm', title: 't' }, USER);
  const [artifact] = addEntry(
    store,
    ticketId,
    { kind: 'progress', title: 'Evidence', attachments: [attachment] },
    USER,
  ).artifacts;
  if (!artifact) throw new Error('Nothing attached');
  return artifact;
}

function existsTicket(store: Store, id: string): boolean {
  return store.db.query('SELECT 1 FROM tickets WHERE id = ?').get(id) !== null;
}

function html(name: string, title: string): Attachment {
  return { type: 'bytes', name, data: new TextEncoder().encode(`<h1>${title}</h1>`), caption: title };
}

function prLink(): Attachment {
  return { type: 'link', url: 'https://github.com/acme/storm/pull/7', label: 'PR' };
}
