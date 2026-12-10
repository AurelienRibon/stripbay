import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentWorktree } from '../src/git/worktree';
import { tempDir } from './helpers';
import { commitAsync, gitAsync, onGitHub, pushAsync, repos } from './repos';

const NAME = 'storm-12-chart-flicker';

describe.concurrent('agent worktree', () => {
  test('is cut from the default branch of origin as it is now, on a branch that tracks nothing', async () => {
    const { checkout, author } = repos();
    await onGitHub(checkout, 'https://github.com/acme/storm');
    const pushed = await pushAsync(author, { 'README.md': 'pushed since the checkout last fetched' });
    const worktree = await agentWorktree(checkout, 'storm-12', NAME);
    const cwd = join(realpathSync(checkout), `.claude/worktrees/${NAME}`);
    expect(worktree).toEqual({ cwd, branch: NAME });
    expect(await gitAsync(cwd, 'rev-parse', 'HEAD')).toBe(pushed);
    expect(await gitAsync(cwd, 'for-each-ref', '--format=%(upstream)', `refs/heads/${NAME}`)).toBe('');
    expect(await gitAsync(checkout, 'branch', '--show-current')).toBe('main');
  });

  test('is cut from the local default branch without GitHub: Stripbay merges the work there', async () => {
    const { checkout, author } = repos();
    await pushAsync(author, { 'README.md': 'pushed to an origin Stripbay never reads' });
    const merged = await commitAsync(checkout, { 'chart.ts': 'merged here by Stripbay' });
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'elsewhere');
    const worktree = await agentWorktree(checkout, 'storm-12', NAME);
    expect(await gitAsync(worktree?.cwd ?? checkout, 'rev-parse', 'HEAD')).toBe(merged);
  });

  test('is taken as it is when it exists, and checks out a branch that outlived it', async () => {
    const { checkout, author } = repos();
    const first = await agentWorktree(checkout, 'storm-12', NAME);
    if (!first) throw new Error('No worktree');
    const work = await commitAsync(first.cwd, { 'chart.ts': 'half done' });
    await pushAsync(author, { 'README.md': 'main moved on' });
    expect(await agentWorktree(checkout, 'storm-12', NAME)).toEqual(first);
    expect(await gitAsync(first.cwd, 'rev-parse', 'HEAD')).toBe(work);
    rmSync(first.cwd, { recursive: true });
    expect(await agentWorktree(checkout, 'storm-12', NAME)).toEqual(first);
    expect(await gitAsync(first.cwd, 'rev-parse', 'HEAD')).toBe(work);
  });

  test('is cut from the default branch as last fetched when another fetch holds it', async () => {
    const { checkout, author } = repos();
    const fetched = await gitAsync(checkout, 'rev-parse', 'origin/main');
    await pushAsync(author, { 'README.md': 'pushed as the checkout fetches' });
    writeFileSync(join(checkout, '.git/refs/remotes/origin/main.lock'), fetched);
    const worktree = await agentWorktree(checkout, 'storm-12', NAME);
    expect(worktree?.branch).toBe(NAME);
    expect(await gitAsync(worktree?.cwd ?? checkout, 'rev-parse', 'HEAD')).toBe(fetched);
  });

  test('is the one the ticket already has, under the name it was given then', async () => {
    const { checkout } = repos();
    const old = await agentWorktree(checkout, 'storm-12', 'storm-12');
    if (!old) throw new Error('No worktree');
    expect((await agentWorktree(checkout, 'storm-1', 'storm-1-not-12'))?.branch).toBe('storm-1-not-12');
    expect(await agentWorktree(checkout, 'storm-12', NAME)).toEqual(old);
    rmSync(old.cwd, { recursive: true });
    expect(await agentWorktree(checkout, 'storm-12', NAME)).toEqual(old);
    expect(await gitAsync(checkout, 'branch', '--list', 'storm-12*', '--format=%(refname:short)')).toBe('storm-12');
  });

  test('keeps the agent in the folder of the app, when the app is a folder of the repository', async () => {
    const { checkout, author } = repos();
    await pushAsync(author, { 'app-luck/package.json': '{}' });
    await gitAsync(checkout, 'pull', '--quiet', '--ff-only');
    const worktree = await agentWorktree(join(checkout, 'app-luck'), 'luck-3', 'luck-3-faster-draws');
    expect(worktree?.cwd).toBe(join(realpathSync(checkout), '.claude/worktrees/luck-3-faster-draws/app-luck'));
  });

  test('is cut from the commit the repository is on when it has no origin', async () => {
    const repo = tempDir();
    await gitAsync(repo, 'init', '--quiet', '--initial-branch=main');
    const head = await commitAsync(repo, { 'README.md': 'local only' });
    const worktree = await agentWorktree(repo, 'storm-12', NAME);
    expect(worktree?.branch).toBe(NAME);
    expect(await gitAsync(worktree?.cwd ?? repo, 'rev-parse', 'HEAD')).toBe(head);
  });

  // Alone: git refusing the worktree while the other tests run git makes Bun 1.3 lose the exit of one of theirs.
  test.serial('is none for a folder in no repository, and says what git refused', async () => {
    const folder = tempDir();
    mkdirSync(join(folder, 'storm.ui'));
    expect(await agentWorktree(folder, 'storm-12', NAME)).toBeNull();
    const { checkout } = repos();
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'storm-12');
    writeFileSync(join(checkout, 'README.md'), 'on the branch of the ticket');
    expect(agentWorktree(checkout, 'storm-12', NAME)).rejects.toThrow(/git made no worktree for the agent: .*storm-12/);
  });
});
