import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, truncateSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { StripbayError } from '../src/core/errors';
import { makeRepository } from '../src/git/repository';
import { readTarget } from '../src/git/target';
import { agentWorktree } from '../src/git/worktree';
import { tempDir } from './helpers';
import { gitAsync, repos } from './repos';

// git reads the owner's configuration (identity, hooks, signing) as Stripbay does: here, one of the test's own.
const saved = { global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_NOSYSTEM };
const WITH_IDENTITY = join(tempDir(), 'gitconfig');

beforeAll(() => {
  writeFileSync(WITH_IDENTITY, '[user]\n\tname = Owner\n\temail = owner@example.com\n');
  process.env.GIT_CONFIG_GLOBAL = WITH_IDENTITY;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
});

afterAll(() => {
  restore('GIT_CONFIG_GLOBAL', saved.global);
  restore('GIT_CONFIG_NOSYSTEM', saved.system);
});

describe('repository made for an app folder', () => {
  test('has the folder in a first commit on main, without dependencies, secrets or large files', async () => {
    const folder = project({
      'index.html': '<h1>Recipes</h1>',
      'node_modules/lib/index.js': 'dependency',
      '.env': 'API_KEY=secret',
      '.env.example': 'API_KEY=',
      'notes/todo.md': 'soups',
    });
    sized(join(folder, 'clips/intro [1].mp4'), 12e6);
    const made = await makeRepository(folder);
    expect(made).toEqual({
      made: true,
      folder,
      commit: await gitAsync(folder, 'rev-parse', 'HEAD'),
      largeFiles: [{ path: 'clips/intro [1].mp4', bytes: 12e6 }],
      identity: false,
    });
    expect(await tracked(folder)).toEqual(['.env.example', '.gitignore', 'index.html', 'notes/todo.md']);
    expect(await gitAsync(folder, 'branch', '--show-current')).toBe('main');
    expect(await gitAsync(folder, 'log', '--format=%an %s')).toBe(
      'Owner First commit: the folder as Stripbay found it',
    );
    expect(await gitAsync(folder, 'status', '--porcelain')).toBe('');
    expect(readFileSync(join(folder, '.gitignore'), 'utf8')).toEndWith('# Too large for git\n/clips/intro \\[1].mp4\n');
  });

  test('then gives agents a worktree from main, which Stripbay merges into on this machine', async () => {
    const folder = project({ 'index.html': 'v1' });
    const made = await makeRepository(folder);
    expect(await readTarget(folder)).toEqual({ github: null, base: 'main', branch: 'main' });
    const worktree = await agentWorktree(folder, 'luck-3', 'luck-3-faster-draws');
    expect(worktree?.branch).toBe('luck-3-faster-draws');
    expect(await gitAsync(worktree?.cwd ?? folder, 'rev-parse', 'HEAD')).toBe(made?.made ? made.commit : '');
    expect(await gitAsync(folder, 'status', '--porcelain')).toBe('');
  });

  test('keeps the .gitignore the folder had, with the last word on its own exceptions', async () => {
    const folder = project({ '.gitignore': 'drafts/\n!.env.shared\n', 'drafts/a.md': 'a', '.env.shared': 'PORT=1' });
    await makeRepository(folder);
    expect(await tracked(folder)).toEqual(['.env.shared', '.gitignore']);
    expect(readFileSync(join(folder, '.gitignore'), 'utf8')).toEndWith(
      '.claude/settings.local.json\n\ndrafts/\n!.env.shared\n',
    );
  });

  test('goes by Stripbay where git has no name on this machine', async () => {
    const folder = project({ 'index.html': 'v1' });
    process.env.GIT_CONFIG_GLOBAL = '/dev/null';
    try {
      expect(await makeRepository(folder)).toMatchObject({ made: true, identity: true });
      expect(await gitAsync(folder, 'log', '--format=%an <%ae>')).toBe('Stripbay <stripbay@localhost>');
      expect(await gitAsync(folder, 'config', '--local', 'user.name')).toBe('Stripbay');
    } finally {
      process.env.GIT_CONFIG_GLOBAL = WITH_IDENTITY;
    }
  });

  test('is made once when two agents are launched at once', async () => {
    const folder = project({ 'index.html': 'v1' });
    const [first, second] = await Promise.all([makeRepository(folder), makeRepository(folder)]);
    expect(first).toMatchObject({ made: true });
    expect(second).toBeNull();
    expect(await gitAsync(folder, 'rev-list', '--count', 'HEAD')).toBe('1');
  });

  test('is none in a repository, in a folder that holds one, or one with a .git of its own', async () => {
    const { checkout } = repos();
    mkdirSync(join(checkout, 'site'));
    const parent = project({ 'notes.md': 'my projects' });
    mkdirSync(join(parent, 'apps/site'), { recursive: true });
    await gitAsync(join(parent, 'apps/site'), 'init', '--quiet');
    const broken = project({ '.git/HEAD': 'nothing git reads' });
    for (const folder of [checkout, join(checkout, 'site'), parent, broken]) {
      expect(await makeRepository(folder)).toBeNull();
    }
    expect(existsSync(join(parent, '.gitignore'))).toBe(false);
    expect(existsSync(join(parent, '.git'))).toBe(false);
  });

  test('is none, with why, in a folder too heavy for a first commit', async () => {
    const folder = project({ 'index.html': 'v1' });
    for (let n = 0; n < 51; n++) sized(join(folder, `photos/${n}.jpg`), 9.9e6);
    expect(await makeRepository(folder)).toEqual({
      made: false,
      folder,
      why: '505 MB, more than 500 MB for a first commit',
    });
    expect(existsSync(join(folder, '.gitignore'))).toBe(false);
  });

  test('is undone when git fails on the way, and says what it said', async () => {
    const folder = project({ 'index.html': 'v1', '.gitignore': 'drafts/\n', 'locked.txt': 'unreadable' });
    chmodSync(join(folder, 'locked.txt'), 0o000);
    try {
      const failed = await makeRepository(folder).catch((error: unknown) => error);
      expect(failed).toBeInstanceOf(StripbayError);
      expect(failed).toMatchObject({ message: expect.stringMatching(/could not make .+ a git repository/) });
      expect(failed).toMatchObject({ detail: expect.stringContaining('locked.txt') });
      expect(existsSync(join(folder, '.git'))).toBe(false);
      expect(readFileSync(join(folder, '.gitignore'), 'utf8')).toBe('drafts/\n');
    } finally {
      chmodSync(join(folder, 'locked.txt'), 0o644);
    }
  });
});

// A folder in no repository, with the files.
function project(files: Record<string, string>): string {
  const folder = realpathSync(tempDir());
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
  return folder;
}

// A file of that size, written in no time: the disk holds none of it.
function sized(path: string, bytes: number): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, '');
  truncateSync(path, bytes);
}

async function tracked(folder: string): Promise<string[]> {
  return (await gitAsync(folder, 'ls-files')).split('\n');
}

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
