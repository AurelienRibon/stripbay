import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { headOf, selfUpdateRoot } from '../src/update/checkout';
import { startUpdater, type Updater, type UpdateSteps } from '../src/update/updater';
import { tempDir } from './helpers';

// Real git repositories: an origin, the checkout the server runs from, and an author pushing to main.
interface Repos {
  checkout: string;
  author: string;
}

const NEVER_MS = 10 * 60_000;
const updaters: Updater[] = [];
afterEach(() => {
  for (const updater of updaters.splice(0)) updater.stop();
});

describe('self update', () => {
  test('does nothing while the checkout is on origin/main', async () => {
    const { checkout } = repos();
    const { updater, calls, changes } = start(checkout);
    await updater.check();
    expect(updater.status()).toMatchObject({ state: 'current', message: '', commit: await headOf(checkout) });
    expect(calls).toEqual([]);
    expect(changes.count).toBe(0);
  });

  test('pulls a UI change and rebuilds the UI, without restarting', async () => {
    const { checkout, author } = repos();
    const { updater, calls, changes } = start(checkout);
    await updater.check();
    const pushed = push(author, { 'web/src/App.vue': 'new ui' });
    await updater.check();
    expect(await headOf(checkout)).toBe(pushed);
    expect(calls).toEqual(['build']);
    expect(updater.status()).toMatchObject({ state: 'current', commit: pushed });
    expect(changes.count).toBeGreaterThan(0);
  });

  test('restarts on a server change, after proving the new code starts', async () => {
    const { checkout, author } = repos();
    const { updater, calls } = start(checkout);
    await updater.check();
    push(author, { 'src/server/main.ts': 'new server' });
    await updater.check();
    expect(calls).toEqual(['preflight', 'restart']);
  });

  test('installs changed dependencies first, and rebuilds the UI for the code it shares with the server', async () => {
    const { checkout, author } = repos();
    const { updater, calls } = start(checkout);
    await updater.check();
    push(author, { 'package.json': '{"v":2}', 'web/bun.lock': 'v2', 'src/core/types.ts': 'shared' });
    await updater.check();
    expect(calls).toEqual(['install root', 'install web', 'build', 'preflight', 'restart']);
  });

  test('leaves a checkout with uncommitted changes alone, and says so, until it is clean', async () => {
    const { checkout, author } = repos();
    const { updater, calls } = start(checkout);
    await updater.check();
    const before = await headOf(checkout);
    writeFileSync(join(checkout, 'README.md'), 'work in progress');
    writeFileSync(join(checkout, 'untracked.txt'), 'not in the way');
    const pushed = push(author, { 'web/src/App.vue': 'new ui' });
    await updater.check();
    expect(updater.status()).toMatchObject({
      state: 'blocked',
      message: 'the main checkout has uncommitted changes',
      commit: before,
    });
    expect(await headOf(checkout)).toBe(before);
    expect(calls).toEqual([]);

    git(checkout, 'checkout', '--', 'README.md');
    await updater.check();
    expect(updater.status()).toMatchObject({ state: 'current', commit: pushed });
  });

  test('leaves a checkout that is not on main alone', async () => {
    const { checkout, author } = repos();
    const { updater, calls } = start(checkout);
    await updater.check();
    git(checkout, 'checkout', '--quiet', '-b', 'feature');
    push(author, { 'src/server/main.ts': 'new server' });
    await updater.check();
    expect(updater.status()).toMatchObject({
      state: 'blocked',
      message: 'the main checkout is on branch feature, not on main',
    });
    expect(calls).toEqual([]);
  });

  test('refuses to move a main that has commits of its own', async () => {
    const { checkout, author } = repos();
    const { updater } = start(checkout);
    await updater.check();
    commit(checkout, { 'local.txt': 'local' });
    push(author, { 'web/src/App.vue': 'new ui' });
    await updater.check();
    expect(updater.status().message).toBe('main has local commits that are not on origin');
  });

  test('keeps the previous version when the build fails, and tries again only on a new commit', async () => {
    const { checkout, author } = repos();
    const { updater, calls, fail } = start(checkout);
    await updater.check();
    const served = await headOf(checkout);
    fail.build = 'error TS2322: type mismatch in App.vue';
    push(author, { 'web/src/App.vue': 'broken', 'src/server/main.ts': 'new server' });
    await updater.check();
    expect(updater.status()).toMatchObject({
      state: 'failed',
      message: 'error TS2322: type mismatch in App.vue',
      commit: served,
    });
    expect(calls).toEqual(['build']);
    await updater.check();
    expect(calls).toEqual(['build']);

    fail.build = null;
    const fixed = push(author, { 'web/src/App.vue': 'fixed' });
    await updater.check();
    expect(calls).toEqual(['build', 'build', 'preflight', 'restart']);
    expect(updater.status()).toMatchObject({ state: 'current', commit: fixed });
  });

  test('brings into service a commit someone else pulled', async () => {
    const { checkout, author } = repos();
    const { updater, calls } = start(checkout);
    await updater.check();
    push(author, { 'web/src/App.vue': 'new ui' });
    git(checkout, 'pull', '--quiet', '--ff-only');
    await updater.check();
    expect(calls).toEqual(['build']);
  });

  test('only follows main from the main worktree of a repository', async () => {
    const { checkout } = repos();
    expect(await selfUpdateRoot(checkout)).toBe(checkout);
    const linked = join(tempDir(), 'linked');
    git(checkout, 'worktree', 'add', '--quiet', linked, '-b', 'agent');
    expect(await selfUpdateRoot(linked)).toBeNull();
    expect(await selfUpdateRoot(tempDir())).toBeNull();
  });
});

// An updater on the checkout whose steps only record that they ran, or fail with the given reason.
function start(checkout: string) {
  const calls: string[] = [];
  const changes = { count: 0 };
  const fail: { build: string | null } = { build: null };
  const steps: UpdateSteps = {
    install: async (where) => void calls.push(`install ${where}`),
    async buildWeb() {
      calls.push('build');
      if (fail.build) throw new Error(fail.build);
    },
    preflight: async () => void calls.push('preflight'),
    restart: async () => void calls.push('restart'),
  };
  const updater = startUpdater(checkout, steps, () => changes.count++, NEVER_MS);
  updaters.push(updater);
  return { updater, calls, changes, fail };
}

function repos(): Repos {
  const dir = tempDir();
  const [origin, author, checkout] = [join(dir, 'origin.git'), join(dir, 'author'), join(dir, 'checkout')];
  git(dir, 'init', '--quiet', '--bare', '--initial-branch=main', origin);
  git(dir, 'clone', '--quiet', origin, author);
  git(author, 'checkout', '--quiet', '-b', 'main');
  push(author, { 'README.md': 'docket', 'package.json': '{"v":1}', 'web/bun.lock': 'v1' });
  git(dir, 'clone', '--quiet', origin, checkout);
  return { checkout, author };
}

// Commits the files on main and pushes them to origin. Returns the new commit.
function push(author: string, files: Record<string, string>): string {
  const sha = commit(author, files);
  git(author, 'push', '--quiet', 'origin', 'main');
  return sha;
}

function commit(repo: string, files: Record<string, string>): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '-m', `Change ${Object.keys(files).join(', ')}`);
  return git(repo, 'rev-parse', 'HEAD');
}

// The owner's git configuration (signing, hooks, templates) stays out of the test repositories.
function git(cwd: string, ...args: string[]): string {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'];
  const result = Bun.spawnSync(['git', ...identity, ...args], {
    cwd,
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
  });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}
