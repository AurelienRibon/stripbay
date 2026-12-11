import { afterEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTintSettings } from '../src/core/tint';
import { setUiSettings, uiSettings } from '../src/core/ui-settings';
import { DEFAULT_UI_SETTINGS, type PageBoot } from '../src/core/ui-settings-rules';
import { startServer, type RunningServer } from '../src/server/main';
import { tempDir, testStore } from './helpers';

describe('what the pages remember of the owner', () => {
  test('is the default until he chooses', () => {
    expect(uiSettings(tempDir())).toEqual(DEFAULT_UI_SETTINGS);
  });

  test('is kept in the home, each setting on its own', async () => {
    const home = tempDir();
    writeFileSync(join(home, '.env'), 'TERMINAL_APP=ghostty\n');
    expect(setUiSettings(home, { theme: 'dark' })).toEqual({ ...DEFAULT_UI_SETTINGS, theme: 'dark' });
    const agent = { model: 'claude-sonnet-5-5', effort: 'medium' } as const;
    expect(setUiSettings(home, { hidePrivate: true, agent })).toEqual({ theme: 'dark', hidePrivate: true, agent });
    expect(await Bun.file(join(home, '.env')).text()).toBe(
      'TERMINAL_APP=ghostty\nTHEME=dark\nHIDE_PRIVATE=true\nLAST_AGENT_MODEL=claude-sonnet-5-5\nLAST_AGENT_EFFORT=medium\n',
    );
  });

  test('falls back to the default for what it cannot read', () => {
    const home = tempDir();
    writeFileSync(join(home, '.env'), 'THEME=sepia\nHIDE_PRIVATE=yes\nLAST_AGENT_MODEL=gone\n');
    expect(uiSettings(home)).toEqual(DEFAULT_UI_SETTINGS);
  });
});

describe('the server, for its pages', () => {
  let server: RunningServer;
  afterEach(() => server.stop());

  test('changes the settings given, and refuses what is none', async () => {
    const store = testStore();
    server = startServer({ store, port: 0 });
    const patch = (body: unknown) =>
      fetch(`${server.url}/api/settings/ui`, { method: 'PATCH', body: JSON.stringify(body) });
    expect(await (await patch({ theme: 'light' })).json()).toEqual({ ...DEFAULT_UI_SETTINGS, theme: 'light' });
    expect((await patch({ theme: 'sepia' })).status).toBe(400);
    expect(await (await fetch(`${server.url}/api/settings/ui`)).json()).toMatchObject({ theme: 'light' });
  });

  test('gives a page its settings and its color as a script, before it draws', async () => {
    const store = testStore();
    setUiSettings(store.home, { theme: 'dark', hidePrivate: true });
    setTintSettings(store.home, { preset: 'sage', custom: null });
    server = startServer({ store, port: 0 });
    const response = await fetch(`${server.url}/api/boot.js`);
    expect(response.headers.get('content-type')).toBe('text/javascript;charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const page: { stripbayBoot?: PageBoot } = {};
    new Function('window', await response.text())(page);
    expect(page.stripbayBoot).toEqual({
      ui: { ...DEFAULT_UI_SETTINGS, theme: 'dark', hidePrivate: true },
      tint: { preset: 'sage', custom: null },
    });
  });
});
