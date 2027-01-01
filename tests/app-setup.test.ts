import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { trustReader } from '../src/claude/trust';
import { appSetup, openToTrust } from '../src/core/app-setup';
import { getApp, updateApp } from '../src/core/apps';
import { listJournal } from '../src/core/stripbay-journal';
import type { TerminalHost } from '../src/core/terminal';
import type { ListedApp } from '../src/core/types';
import { makeRepository } from '../src/git/repository';
import { startServer } from '../src/server/main';
import { fakeLauncher, tempDir, testStore } from './helpers';
import { gitAsync } from './repos';

// Claude Code's state and git's configuration, of the test's own.
const NAMES = ['CLAUDE_CONFIG_DIR', 'STRIPBAY_CLAUDE', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'] as const;
const saved = NAMES.map((name) => [name, process.env[name]] as const);
let config: string;

beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = join(tempDir(), 'gitconfig');
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  delete process.env.STRIPBAY_CLAUDE;
});

beforeEach(() => {
  config = tempDir();
  process.env.CLAUDE_CONFIG_DIR = config;
});

afterAll(() => {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function trust(...folders: string[]): void {
  const projects = Object.fromEntries(folders.map((folder) => [folder, { hasTrustDialogAccepted: true }]));
  writeFileSync(join(config, '.claude.json'), JSON.stringify({ projects }));
}

function folderIn(parent: string, name: string): string {
  const folder = join(parent, name);
  mkdirSync(folder, { recursive: true });
  return folder;
}

// As Claude Code answers `claude --bg` in each of these folders.
describe('trust of a folder', () => {
  test('is missing before Claude Code ever ran, and never kept for the home folder', async () => {
    const folder = realpathSync(tempDir());
    expect(await trustReader()(folder)).toBe('untrusted');
    trust(folder, homedir());
    expect(await trustReader()(folder)).toBe('trusted');
    expect(await trustReader()(homedir())).toBe('home');
  });

  test('covers a whole repository from its main checkout, not from a folder of it or above it', async () => {
    const above = realpathSync(tempDir());
    const root = folderIn(above, 'storm');
    writeFileSync(join(root, 'index.html'), 'Storm');
    await makeRepository(root);
    const inside = folderIn(root, 'web');
    const worktree = join(root, '.claude/worktrees/storm-1');
    await gitAsync(root, 'worktree', 'add', '--quiet', '-b', 'storm-1', worktree);
    const answers = () => Promise.all([root, inside, worktree].map(trustReader()));
    trust(root);
    expect(await answers()).toEqual(['trusted', 'trusted', 'trusted']);
    trust(above, inside);
    expect(await answers()).toEqual(['untrusted', 'untrusted', 'untrusted']);
  });

  test('comes from a folder above only where Stripbay makes no repository', async () => {
    const above = realpathSync(tempDir());
    const fresh = folderIn(above, 'fresh');
    const several = folderIn(above, 'several');
    await gitAsync(folderIn(several, 'storm'), 'init', '--quiet');
    writeFileSync(join(several, 'storm/README.md'), 'Storm');
    trust(above);
    expect(await trustReader()(fresh)).toBe('untrusted');
    expect(await trustReader()(several)).toBe('trusted');
    expect(existsSync(join(fresh, '.git'))).toBe(false); // looking makes nothing
  });

  test('is unknown when the state of Claude Code does not read', async () => {
    writeFileSync(join(config, '.claude.json'), '{"projects": {"/tmp"');
    expect(await trustReader()(realpathSync(tempDir()))).toBeNull();
  });
});

describe('setup of an app', () => {
  test('asks for a folder, then for its trust, and keeps what it knew while Claude Code cannot tell', async () => {
    const store = testStore();
    const launcher = fakeLauncher();
    const setup = () => appSetup(getApp(store, 'storm'), launcher);
    updateApp(store, 'storm', { paths: [] });
    expect(await setup()).toEqual({ left: 'folder', folder: null });
    const [folder = ''] = updateApp(store, 'storm', { paths: [tempDir()] }).paths;
    expect(await setup()).toBeNull();
    launcher.folderTrust = 'untrusted';
    expect(await setup()).toEqual({ left: 'trust', folder });
    launcher.folderTrust = 'home';
    expect(await setup()).toEqual({ left: 'project-folder', folder });
    launcher.folderTrust = null;
    expect(await setup()).toBeNull();
    const before = { left: 'trust' as const, folder };
    expect(await appSetup(getApp(store, 'storm'), launcher, before)).toEqual(before);
  });

  test('opens Claude Code in the folder, made a repository first', async () => {
    const store = testStore();
    const launcher = fakeLauncher();
    const [folder = ''] = updateApp(store, 'storm', { paths: [tempDir()] }).paths;
    launcher.newRepository = { made: true, folder, commit: 'abc1234def', largeFiles: [], identity: false };
    const opened: string[] = [];
    const host: TerminalHost = {
      installed: () => ['terminal'],
      open: async (_app, _cwd, command) => void opened.push(command),
    };
    expect(await openToTrust(store, launcher, host, 'storm')).toBe('terminal');
    expect(opened).toEqual([`cd ${folder} && claude`]);
    expect(listJournal(store, { limit: 1 })[0]).toMatchObject({ source: 'checkouts', ticketId: null });
    await expect(openToTrust(store, launcher, null, 'storm')).rejects.toThrow('opens no terminal');
  });

  test('comes with the list of the apps, and leaves it once the owner has answered', async () => {
    const store = testStore();
    const launcher = fakeLauncher();
    launcher.folderTrust = 'untrusted';
    const server = startServer({ store, port: 0, webDist: tempDir(), launcher, changesEveryMs: 10 });
    const setupOf = async (key: string) => {
      const response = await fetch(`${server.url}/api/apps`);
      const listed = (await response.json()) as ListedApp[];
      return listed.find((app) => app.key === key)?.setup;
    };
    const app = { key: 'atelier', name: 'Atelier', prefix: 'ATEL', paths: [tempDir()] };
    await fetch(`${server.url}/api/apps`, { method: 'POST', body: JSON.stringify(app) });
    expect(await setupOf('atelier')).toMatchObject({ left: 'trust' });
    launcher.folderTrust = 'trusted';
    const deadline = Date.now() + 4000;
    while ((await setupOf('atelier')) && Date.now() < deadline) await Bun.sleep(50);
    expect(await setupOf('atelier')).toBeNull();
    await server.stop();
  });
});
