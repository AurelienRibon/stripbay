import { existsSync, readFileSync } from 'node:fs';
import { StripbayError } from '../core/errors';

// The latest version of Stripbay.app out, as the feed Sparkle updates it from lists it (product.ts): the server reads
// it to announce a newer one in the sidebar. The feed lists one version, the latest. One that needs a newer macOS
// than this Mac's is no news: Sparkle would not install it.

export interface Release {
  version: string; // the short version: 1.4.0
  build: string; // its CFBundleVersion: 10400
  minimumSystemVersion: string | null; // of macOS: 13.3
}

// The latest release, null when the feed lists none.
export type ReleaseReader = () => Promise<Release | null>;

// `feed` is a URL, or the path of a file (a demo, a test).
export function feedReader(feed: string): ReleaseReader {
  return async () => latestRelease(await readFeed(feed));
}

// Its first item: generate_appcast writes the latest version first.
export function latestRelease(xml: string): Release | null {
  const item = /<item>([\s\S]*?)<\/item>/.exec(xml)?.[1];
  if (!item) return null;
  const version = tag(item, 'sparkle:shortVersionString');
  const build = tag(item, 'sparkle:version');
  if (!version || !build) return null;
  return { version, build, minimumSystemVersion: tag(item, 'sparkle:minimumSystemVersion') };
}

// The release is newer than the build that runs, and installs on a Mac of version `macos` (null: not a Mac, any).
export function isNewer(release: Release, build: string, macos: string | null): boolean {
  const installs = !release.minimumSystemVersion || !macos || atLeast(macos, release.minimumSystemVersion);
  return Number(release.build) > Number(build) && installs;
}

// The version of macOS this machine runs, null elsewhere.
export function macosVersion(): string | null {
  if (!existsSync(SYSTEM_VERSION)) return null;
  return /<key>ProductVersion<\/key>\s*<string>([^<]+)</.exec(readFileSync(SYSTEM_VERSION, 'utf8'))?.[1] ?? null;
}

const SYSTEM_VERSION = '/System/Library/CoreServices/SystemVersion.plist';
const FEED_TIMEOUT_MS = 30_000;

async function readFeed(feed: string): Promise<string> {
  if (!/^https?:\/\//.test(feed)) return readFileSync(feed, 'utf8');
  const response = await fetch(feed, { signal: AbortSignal.timeout(FEED_TIMEOUT_MS) });
  if (!response.ok) throw new StripbayError('failed', `${feed} answered ${response.status}`);
  return response.text();
}

// The text of the first <name> element, null when absent or empty.
function tag(xml: string, name: string): string | null {
  return new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1]?.trim() || null;
}

// 26.1 is at least 13.3: each part compared as a number.
function atLeast(version: string, minimum: string): boolean {
  const have = version.split('.').map(Number);
  const need = minimum.split('.').map(Number);
  for (let i = 0; i < Math.max(have.length, need.length); i++) {
    const delta = (have[i] ?? 0) - (need[i] ?? 0);
    if (delta !== 0) return delta > 0;
  }
  return true;
}
