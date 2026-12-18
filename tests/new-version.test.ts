import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pkg from '../package.json';
import type { JournalPage } from '../src/core/types';
import { buildNumber } from '../src/desktop/app';
import { feedReader, isNewer, latestRelease, type Release } from '../src/desktop/releases';
import type { ChangeHub } from '../src/server/changes';
import { startServer } from '../src/server/main';
import { watchReleases } from '../src/server/new-version';
import { tempDir, testStore, until } from './helpers';

const RUNNING = buildNumber(pkg.version);
const NEXT: Release = { version: '99.0.0', build: buildNumber('99.0.0'), minimumSystemVersion: '13.3' };

describe('the feed of new versions', () => {
  test('gives the version of its first item, as generate_appcast writes it', () => {
    expect(latestRelease(feed(NEXT))).toEqual(NEXT);
    expect(latestRelease(feed({ ...NEXT, minimumSystemVersion: null }))?.minimumSystemVersion).toBeNull();
  });

  test('gives none when it lists no version', () => {
    expect(latestRelease('<rss><channel><title>Stripbay</title></channel></rss>')).toBeNull();
  });

  test('is read from a file as well as a URL', async () => {
    const path = join(tempDir(), 'appcast.xml');
    writeFileSync(path, feed(NEXT));
    expect(await feedReader(path)()).toEqual(NEXT);
  });

  test('announces a newer build only, that installs on this macOS', () => {
    expect(isNewer(NEXT, RUNNING, '26.1')).toBe(true);
    expect(isNewer({ ...NEXT, build: RUNNING }, RUNNING, '26.1')).toBe(false);
    expect(isNewer(NEXT, buildNumber('99.0.1'), '26.1')).toBe(false);
    expect(isNewer({ ...NEXT, minimumSystemVersion: '26.2' }, RUNNING, '26.1')).toBe(false);
    expect(isNewer({ ...NEXT, minimumSystemVersion: '26.1' }, RUNNING, '26.1')).toBe(true);
    expect(isNewer({ ...NEXT, minimumSystemVersion: '13.3' }, RUNNING, '26')).toBe(true);
    expect(isNewer({ ...NEXT, minimumSystemVersion: '26.2' }, RUNNING, null)).toBe(true);
  });
});

describe('new versions on the server', () => {
  test('reads the feed at once, tells the pages when a version comes, and keeps it through a failed reading', async () => {
    const readings: Array<Release | null | Error> = [null, NEXT, new Error('offline'), NEXT];
    let notified = 0;
    const changes: ChangeHub = { notify: () => notified++, subscribe: () => () => {}, stop: () => {} };
    const read = async () => {
      const next = readings.shift() ?? NEXT;
      if (next instanceof Error) throw next;
      return next;
    };
    let runs = 0;
    const watch = watchReleases(read, changes, () => runs++, 5);
    try {
      await until(() => runs >= 3);
      expect(watch.newer()).toEqual({ version: '99.0.0' });
      expect(watch.state()).toBe('Could not read the feed: offline');
      await until(() => runs >= 4);
      expect(watch.state()).toBe('99.0.0 is out');
      expect(notified).toBe(1);
    } finally {
      watch.stop();
    }
  });

  test('forgets a version once this one is the latest', async () => {
    const readings = [NEXT, null];
    let runs = 0;
    const changes: ChangeHub = { notify: () => {}, subscribe: () => () => {}, stop: () => {} };
    const watch = watchReleases(
      async () => readings.shift() ?? null,
      changes,
      () => runs++,
      5,
    );
    try {
      await until(() => runs >= 2);
      expect(watch.newer()).toBeNull();
      expect(watch.state()).toBe(`${pkg.version} is the latest`);
    } finally {
      watch.stop();
    }
  });

  test('serves the newer version, and lists its loop on the Journal page', async () => {
    const server = startServer({ store: testStore(), port: 0, releases: async () => NEXT });
    try {
      await Bun.sleep(20);
      expect(await (await fetch(`${server.url}/api/new-version`)).json()).toEqual({ version: '99.0.0' });
      const journal = (await (await fetch(`${server.url}/api/journal`)).json()) as JournalPage;
      expect(journal.loops.find((loop) => loop.name === 'New versions')?.state).toBe('99.0.0 is out');
    } finally {
      await server.stop();
    }
    const off = startServer({ store: testStore(), port: 0 });
    try {
      expect(await (await fetch(`${off.url}/api/new-version`)).json()).toBeNull();
    } finally {
      await off.stop();
    }
  });
});

// The feed as Sparkle's generate_appcast writes it, notes and files left out.
function feed(release: Release): string {
  const minimum = release.minimumSystemVersion
    ? `<sparkle:minimumSystemVersion>${release.minimumSystemVersion}</sparkle:minimumSystemVersion>`
    : '';
  return `<?xml version="1.0" standalone="yes"?>
<rss xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle" version="2.0">
    <channel>
        <title>Stripbay</title>
        <item>
            <title>${release.version}</title>
            <sparkle:version>${release.build}</sparkle:version>
            <sparkle:shortVersionString>${release.version}</sparkle:shortVersionString>
            ${minimum}
            <description><![CDATA[<p>What is new.</p>]]></description>
        </item>
    </channel>
</rss>`;
}
