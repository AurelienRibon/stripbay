import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { StripbayError } from '../core/errors';

// Where to look for a Chromium-based browser able to run headless.
export interface BrowserSearch {
  override: string | undefined; // $STRIPBAY_BROWSER
  playwrightCache: string;
  applications: string;
}

// Chrome, Brave and the like copy their whole app (2,000 files) to a system temp folder at each start, and leave it
// there: macOS empties that one when the Mac starts, which then takes minutes.
export const NO_APP_COPY = '--disable-features=MacAppCodeSignClone';

const APP_BINARIES = [
  'Google Chrome.app/Contents/MacOS/Google Chrome',
  'Chromium.app/Contents/MacOS/Chromium',
  'Brave Browser.app/Contents/MacOS/Brave Browser',
  'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

// First match wins: $STRIPBAY_BROWSER, the newest Playwright headless shell, then the installed browsers.
export function findBrowser(search: BrowserSearch = defaultSearch()): string {
  if (search.override) {
    if (existsSync(search.override)) return search.override;
    throw new StripbayError('invalid', `STRIPBAY_BROWSER points to a missing file: ${search.override}`);
  }
  const candidates = [
    newestHeadlessShell(search.playwrightCache),
    ...APP_BINARIES.map((binary) => join(search.applications, binary)),
  ];
  const found = candidates.find((path) => path !== null && existsSync(path));
  if (found) return found;
  throw new StripbayError(
    'not_found',
    'No browser found: install Google Chrome, run "bunx playwright install chromium-headless-shell", or set STRIPBAY_BROWSER',
  );
}

function defaultSearch(): BrowserSearch {
  return {
    override: process.env.STRIPBAY_BROWSER || undefined,
    playwrightCache: join(homedir(), 'Library/Caches/ms-playwright'),
    applications: '/Applications',
  };
}

// <cache>/chromium_headless_shell-<revision>/chrome-headless-shell-<platform>/chrome-headless-shell
function newestHeadlessShell(cache: string): string | null {
  const revisions = listDir(cache)
    .map((name) => ({ name, revision: Number(/^chromium_headless_shell-(\d+)$/.exec(name)?.[1]) }))
    .filter((entry) => Number.isInteger(entry.revision))
    .sort((a, b) => b.revision - a.revision);
  for (const { name } of revisions) {
    const platform = listDir(join(cache, name)).find((entry) => entry.startsWith('chrome-headless-shell-'));
    const binary = platform && join(cache, name, platform, 'chrome-headless-shell');
    if (binary && existsSync(binary)) return binary;
  }
  return null;
}

function listDir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
