import { describe, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findBrowser, NO_APP_COPY, type BrowserSearch } from '../src/shot/browser';
import { runCli, tempDir } from './helpers';

describe('browser discovery', () => {
  test('prefers STRIPBAY_BROWSER, then the newest headless shell, then the installed apps in order', () => {
    const root = tempDir();
    const search: BrowserSearch = {
      override: undefined,
      playwrightCache: join(root, 'ms-playwright'),
      applications: join(root, 'Applications'),
    };
    expect(() => findBrowser(search)).toThrow('No browser found');

    const brave = touch(root, 'Applications/Brave Browser.app/Contents/MacOS/Brave Browser');
    expect(findBrowser(search)).toBe(brave);
    const chromium = touch(root, 'Applications/Chromium.app/Contents/MacOS/Chromium');
    expect(findBrowser(search)).toBe(chromium);

    touch(root, 'ms-playwright/chromium_headless_shell-999/chrome-headless-shell-mac-arm64/chrome-headless-shell');
    const newest = touch(
      root,
      'ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-mac-x64/chrome-headless-shell',
    );
    mkdirSync(join(root, 'ms-playwright/chromium_headless_shell-1300'));
    mkdirSync(join(root, 'ms-playwright/chromium-1400'));
    expect(findBrowser(search)).toBe(newest);

    const custom = touch(root, 'bin/my-chrome');
    expect(findBrowser({ ...search, override: custom })).toBe(custom);
    expect(() => findBrowser({ ...search, override: join(root, 'missing') })).toThrow('STRIPBAY_BROWSER points to');
  });
});

test('keeps the browser from leaving a copy of its app on the disk', async () => {
  const dir = tempDir();
  const browser = join(dir, 'browser');
  writeFileSync(browser, `#!/bin/sh\nprintf '%s\\n' "$@" > '${dir}/args'\n`, { mode: 0o755 });
  await runCli(dir, ['shot', '127.0.0.1:1', 'page.png'], { env: { STRIPBAY_BROWSER: browser } });
  expect(readFileSync(join(dir, 'args'), 'utf8').split('\n')).toContain(NO_APP_COPY);
});

describe.skipIf(!hasBrowser())('stripbay shot', () => {
  test.concurrent(
    'captures the viewport, the full page and the dark scheme',
    async () => {
      // The page is taller in dark mode, so the image height proves the color scheme.
      const page = `<style>body { margin: 0 } div { height: 1000px }
      @media (prefers-color-scheme: dark) { div { height: 1500px } }</style><div></div>`;
      const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response(page, html()) });
      const dir = realpathSync(tempDir());
      try {
        const url = `127.0.0.1:${server.port}/`;
        const [viewport, full] = await Promise.all([
          runCli(dir, ['shot', url, 'view.png', '--size', '400x300', '--wait', '0']),
          runCli(dir, ['shot', url, 'shots/full.png', '--size', '400x300', '--full', '--dark', '--wait', '0']),
        ]);
        expect(viewport.stdout).toBe(`Saved ${join(dir, 'view.png')} (400x300)\n`);
        expect(full.stdout).toBe(`Saved ${join(dir, 'shots/full.png')} (400x1500)\n`);
      } finally {
        await server.stop(true);
      }
    },
    60_000,
  );

  test.concurrent(
    'fails on one line when the page cannot load',
    async () => {
      const result = await runCli(tempDir(), ['shot', 'http://127.0.0.1:9/', 'x.png']);
      expect(result).toMatchObject({ code: 1, stdout: '' });
      expect(result.stderr).toStartWith('stripbay: Cannot load http://127.0.0.1:9/: net::');
    },
    30_000,
  );
});

function touch(root: string, path: string): string {
  const full = join(root, path);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, '');
  return full;
}

function hasBrowser(): boolean {
  try {
    findBrowser();
    return true;
  } catch {
    return false;
  }
}

function html(): ResponseInit {
  return { headers: { 'Content-Type': 'text/html' } };
}
