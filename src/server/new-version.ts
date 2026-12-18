import pkg from '../../package.json';
import type { NewVersion } from '../core/types';
import { buildNumber } from '../desktop/app';
import { isNewer, macosVersion, type ReleaseReader } from '../desktop/releases';
import type { ChangeHub } from './changes';
import { guarded, json, type ServerContext } from './http';

// GET: the version of Stripbay.app newer than this one, for the sidebar to announce. Null when there is none, or when
// nothing watches the feed: only an app that updates itself with Sparkle does.
export function newVersionRoutes(ctx: ServerContext) {
  return {
    '/api/new-version': { GET: guarded(ctx, () => json(ctx.releases?.newer() ?? null)) },
  };
}

export interface ReleaseWatch {
  newer(): NewVersion | null;
  state(): string; // what the last check found, for the list of loops
  stop(): void;
}

export const RELEASES_EVERY_MS = 60 * 60_000;

// Reads the feed now, then every hour. Pages are told when a newer version shows up, and when it goes (the app
// restarts on it). A check that fails keeps what the last one found: a laptop offline is no news.
export function watchReleases(
  read: ReleaseReader,
  changes: ChangeHub,
  onRun: () => void = () => {},
  intervalMs = RELEASES_EVERY_MS,
): ReleaseWatch {
  const build = buildNumber(pkg.version);
  const macos = macosVersion();
  let newer: NewVersion | null = null;
  let state = '';
  const check = async () => {
    try {
      const release = await read();
      const found = release && isNewer(release, build, macos) ? { version: release.version } : null;
      if (found?.version !== newer?.version) changes.notify();
      newer = found;
      state = found ? `${found.version} is out` : `${pkg.version} is the latest`;
    } catch (error) {
      state = `Could not read the feed: ${error instanceof Error ? error.message : String(error)}`;
    }
    onRun();
  };
  void check();
  const timer = setInterval(() => void check(), intervalMs);
  return { newer: () => newer, state: () => state, stop: () => clearInterval(timer) };
}
