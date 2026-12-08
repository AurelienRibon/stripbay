import { describe, expect, test } from 'bun:test';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Attachment } from '../src/core/artifacts';
import { USER } from '../src/core/context';
import type { Store } from '../src/core/db';
import { revealArtifact, revealPin, type Finder } from '../src/core/finder';
import { addEntry } from '../src/core/journal';
import { pinArtifact } from '../src/core/pins';
import { createTicket, deleteTicket } from '../src/core/tickets';
import type { Artifact } from '../src/core/types';
import { testStore } from './helpers';

describe('reveal in the Finder', () => {
  test('shows the stored file of an artifact, selected in its folder', async () => {
    const store = testStore();
    const finder = fakeFinder();
    const { report } = evidence(store);
    await revealArtifact(store, finder, report.id);
    const [revealed = ''] = finder.revealed;
    expect(finder.revealed).toHaveLength(1);
    expect(dirname(revealed)).toBe(join(store.home, 'artifacts', 'STORM-1'));
    expect(revealed).toEndWith('report.html');
    expect(readFileSync(revealed, 'utf8')).toBe('<h1>Benchmark</h1>');
  });

  test('says why it shows nothing: a link, no Finder, an unknown artifact, a file gone', async () => {
    const store = testStore();
    const finder = fakeFinder();
    const { report, link } = evidence(store);
    await expect(revealArtifact(store, finder, link.id)).rejects.toThrow('is a link, it has no file to show');
    await expect(revealArtifact(store, null, report.id)).rejects.toThrow(
      'Stripbay shows no file in the Finder on this machine',
    );
    await expect(revealArtifact(store, finder, 999)).rejects.toThrow('Artifact 999 not found');
    rmSync(join(store.home, 'artifacts', 'STORM-1'), { recursive: true });
    await expect(revealArtifact(store, finder, report.id)).rejects.toThrow(`Artifact ${report.id} has no file left`);
    expect(finder.revealed).toEqual([]);
  });

  test('shows the copy of a pin under its own name, after its ticket is gone too', async () => {
    const store = testStore();
    const finder = fakeFinder();
    const { report, link } = evidence(store);
    const pinnedReport = pinArtifact(store, report.id);
    const pinnedLink = pinArtifact(store, link.id);
    deleteTicket(store, 'STORM-1', USER);
    await revealPin(store, finder, pinnedReport.id);
    expect(finder.revealed).toEqual([join(store.home, 'pins', 'storm', 'report.html')]);
    await expect(revealPin(store, finder, pinnedLink.id)).rejects.toThrow('is a link');
  });
});

// A report and a link, attached to STORM-1.
function evidence(store: Store): { report: Artifact; link: Artifact } {
  createTicket(store, { app: 'storm', title: 'Benchmark' }, USER);
  const attachments: Attachment[] = [
    { type: 'bytes', name: 'report.html', data: new TextEncoder().encode('<h1>Benchmark</h1>'), caption: '' },
    { type: 'link', url: 'https://github.com/acme/storm/pull/7', label: 'PR' },
  ];
  const entry = addEntry(store, 'STORM-1', { kind: 'progress', title: 'Evidence', attachments }, USER);
  const [report, link] = entry.artifacts;
  if (!report || !link) throw new Error('Nothing attached');
  return { report, link };
}

function fakeFinder(): Finder & { revealed: string[] } {
  const revealed: string[] = [];
  return { revealed, reveal: async (path) => void revealed.push(path) };
}
