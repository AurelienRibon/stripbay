import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentWorktree } from '../src/git/worktree';
import { tempDir } from './helpers';
import { commit, git, push, repos } from './repos';

describe('agent worktree', () => {
  test('is cut from the default branch of origin as it is now, on a branch that tracks nothing', async () => {
    const { checkout, author } = repos();
    const pushed = push(author, { 'README.md': 'pushed since the checkout last fetched' });
    const worktree = await agentWorktree(checkout, 'stoic-12');
    const cwd = join(realpathSync(checkout), '.claude/worktrees/stoic-12');
    expect(worktree).toEqual({ cwd, branch: 'stoic-12' });
    expect(git(cwd, 'rev-parse', 'HEAD')).toBe(pushed);
    expect(git(cwd, 'for-each-ref', '--format=%(upstream)', 'refs/heads/stoic-12')).toBe('');
    expect(git(checkout, 'branch', '--show-current')).toBe('main');
  });

  test('is taken as it is when it exists, and checks out a branch that outlived it', async () => {
    const { checkout, author } = repos();
    const first = await agentWorktree(checkout, 'stoic-12');
    if (!first) throw new Error('No worktree');
    const work = commit(first.cwd, { 'chart.ts': 'half done' });
    push(author, { 'README.md': 'main moved on' });
    expect(await agentWorktree(checkout, 'stoic-12')).toEqual(first);
    expect(git(first.cwd, 'rev-parse', 'HEAD')).toBe(work);
    rmSync(first.cwd, { recursive: true });
    expect(await agentWorktree(checkout, 'stoic-12')).toEqual(first);
    expect(git(first.cwd, 'rev-parse', 'HEAD')).toBe(work);
  });

  test('keeps the agent in the folder of the app, when the app is a folder of the repository', async () => {
    const { checkout, author } = repos();
    push(author, { 'app-loto/package.json': '{}' });
    git(checkout, 'pull', '--quiet', '--ff-only');
    const worktree = await agentWorktree(join(checkout, 'app-loto'), 'loto-3');
    expect(worktree?.cwd).toBe(join(realpathSync(checkout), '.claude/worktrees/loto-3/app-loto'));
  });

  test('is cut from the commit the repository is on when it has no origin', async () => {
    const repo = tempDir();
    git(repo, 'init', '--quiet', '--initial-branch=main');
    const head = commit(repo, { 'README.md': 'local only' });
    const worktree = await agentWorktree(repo, 'stoic-12');
    expect(worktree?.branch).toBe('stoic-12');
    expect(git(worktree?.cwd ?? repo, 'rev-parse', 'HEAD')).toBe(head);
  });

  test('is none for a folder in no repository, and says what git refused', async () => {
    const folder = tempDir();
    mkdirSync(join(folder, 'stoic.ui'));
    expect(await agentWorktree(folder, 'stoic-12')).toBeNull();
    const { checkout } = repos();
    git(checkout, 'checkout', '--quiet', '-b', 'stoic-12');
    writeFileSync(join(checkout, 'README.md'), 'on the branch of the ticket');
    expect(agentWorktree(checkout, 'stoic-12')).rejects.toThrow(/git made no worktree for the agent: .*stoic-12/);
  });
});
