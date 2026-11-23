import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentWorktree } from '../src/git/worktree';
import { tempDir } from './helpers';
import { commit, git, push, repos } from './repos';

const NAME = 'storm-12-chart-flicker';

describe('agent worktree', () => {
  test('is cut from the default branch of origin as it is now, on a branch that tracks nothing', async () => {
    const { checkout, author } = repos();
    const pushed = push(author, { 'README.md': 'pushed since the checkout last fetched' });
    const worktree = await agentWorktree(checkout, 'storm-12', NAME);
    const cwd = join(realpathSync(checkout), `.claude/worktrees/${NAME}`);
    expect(worktree).toEqual({ cwd, branch: NAME });
    expect(git(cwd, 'rev-parse', 'HEAD')).toBe(pushed);
    expect(git(cwd, 'for-each-ref', '--format=%(upstream)', `refs/heads/${NAME}`)).toBe('');
    expect(git(checkout, 'branch', '--show-current')).toBe('main');
  });

  test('is taken as it is when it exists, and checks out a branch that outlived it', async () => {
    const { checkout, author } = repos();
    const first = await agentWorktree(checkout, 'storm-12', NAME);
    if (!first) throw new Error('No worktree');
    const work = commit(first.cwd, { 'chart.ts': 'half done' });
    push(author, { 'README.md': 'main moved on' });
    expect(await agentWorktree(checkout, 'storm-12', NAME)).toEqual(first);
    expect(git(first.cwd, 'rev-parse', 'HEAD')).toBe(work);
    rmSync(first.cwd, { recursive: true });
    expect(await agentWorktree(checkout, 'storm-12', NAME)).toEqual(first);
    expect(git(first.cwd, 'rev-parse', 'HEAD')).toBe(work);
  });

  test('is cut from the default branch as last fetched when another fetch holds it', async () => {
    const { checkout, author } = repos();
    const fetched = git(checkout, 'rev-parse', 'origin/main');
    push(author, { 'README.md': 'pushed as the checkout fetches' });
    writeFileSync(join(checkout, '.git/refs/remotes/origin/main.lock'), fetched);
    const worktree = await agentWorktree(checkout, 'storm-12', NAME);
    expect(worktree?.branch).toBe(NAME);
    expect(git(worktree?.cwd ?? checkout, 'rev-parse', 'HEAD')).toBe(fetched);
  });

  test('is the one the ticket already has, under the name it was given then', async () => {
    const { checkout } = repos();
    const old = await agentWorktree(checkout, 'storm-12', 'storm-12');
    if (!old) throw new Error('No worktree');
    expect((await agentWorktree(checkout, 'storm-1', 'storm-1-not-12'))?.branch).toBe('storm-1-not-12');
    expect(await agentWorktree(checkout, 'storm-12', NAME)).toEqual(old);
    rmSync(old.cwd, { recursive: true });
    expect(await agentWorktree(checkout, 'storm-12', NAME)).toEqual(old);
    expect(git(checkout, 'branch', '--list', 'storm-12*', '--format=%(refname:short)')).toBe('storm-12');
  });

  test('keeps the agent in the folder of the app, when the app is a folder of the repository', async () => {
    const { checkout, author } = repos();
    push(author, { 'app-luck/package.json': '{}' });
    git(checkout, 'pull', '--quiet', '--ff-only');
    const worktree = await agentWorktree(join(checkout, 'app-luck'), 'luck-3', 'luck-3-faster-draws');
    expect(worktree?.cwd).toBe(join(realpathSync(checkout), '.claude/worktrees/luck-3-faster-draws/app-luck'));
  });

  test('is cut from the commit the repository is on when it has no origin', async () => {
    const repo = tempDir();
    git(repo, 'init', '--quiet', '--initial-branch=main');
    const head = commit(repo, { 'README.md': 'local only' });
    const worktree = await agentWorktree(repo, 'storm-12', NAME);
    expect(worktree?.branch).toBe(NAME);
    expect(git(worktree?.cwd ?? repo, 'rev-parse', 'HEAD')).toBe(head);
  });

  test('is none for a folder in no repository, and says what git refused', async () => {
    const folder = tempDir();
    mkdirSync(join(folder, 'storm.ui'));
    expect(await agentWorktree(folder, 'storm-12', NAME)).toBeNull();
    const { checkout } = repos();
    git(checkout, 'checkout', '--quiet', '-b', 'storm-12');
    writeFileSync(join(checkout, 'README.md'), 'on the branch of the ticket');
    expect(agentWorktree(checkout, 'storm-12', NAME)).rejects.toThrow(/git made no worktree for the agent: .*storm-12/);
  });
});
