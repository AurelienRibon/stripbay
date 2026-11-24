import { describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentWorktree } from '../src/git/worktree';
import { tempDir } from './helpers';
import { commitAsync, gitAsync, pushAsync, repos } from './repos';

const NAME = 'stoic-12-chart-flicker';

describe.concurrent('agent worktree', () => {
  test('is cut from the default branch of origin as it is now, on a branch that tracks nothing', async () => {
    const { checkout, author } = repos();
    const pushed = await pushAsync(author, { 'README.md': 'pushed since the checkout last fetched' });
    const worktree = await agentWorktree(checkout, 'stoic-12', NAME);
    const cwd = join(realpathSync(checkout), `.claude/worktrees/${NAME}`);
    expect(worktree).toEqual({ cwd, branch: NAME });
    expect(await gitAsync(cwd, 'rev-parse', 'HEAD')).toBe(pushed);
    expect(await gitAsync(cwd, 'for-each-ref', '--format=%(upstream)', `refs/heads/${NAME}`)).toBe('');
    expect(await gitAsync(checkout, 'branch', '--show-current')).toBe('main');
  });

  test('is taken as it is when it exists, and checks out a branch that outlived it', async () => {
    const { checkout, author } = repos();
    const first = await agentWorktree(checkout, 'stoic-12', NAME);
    if (!first) throw new Error('No worktree');
    const work = await commitAsync(first.cwd, { 'chart.ts': 'half done' });
    await pushAsync(author, { 'README.md': 'main moved on' });
    expect(await agentWorktree(checkout, 'stoic-12', NAME)).toEqual(first);
    expect(await gitAsync(first.cwd, 'rev-parse', 'HEAD')).toBe(work);
    rmSync(first.cwd, { recursive: true });
    expect(await agentWorktree(checkout, 'stoic-12', NAME)).toEqual(first);
    expect(await gitAsync(first.cwd, 'rev-parse', 'HEAD')).toBe(work);
  });

  test('is cut from the default branch as last fetched when another fetch holds it', async () => {
    const { checkout, author } = repos();
    const fetched = await gitAsync(checkout, 'rev-parse', 'origin/main');
    await pushAsync(author, { 'README.md': 'pushed as the checkout fetches' });
    writeFileSync(join(checkout, '.git/refs/remotes/origin/main.lock'), fetched);
    const worktree = await agentWorktree(checkout, 'stoic-12', NAME);
    expect(worktree?.branch).toBe(NAME);
    expect(await gitAsync(worktree?.cwd ?? checkout, 'rev-parse', 'HEAD')).toBe(fetched);
  });

  test('is the one the ticket already has, under the name it was given then', async () => {
    const { checkout } = repos();
    const old = await agentWorktree(checkout, 'stoic-12', 'stoic-12');
    if (!old) throw new Error('No worktree');
    expect((await agentWorktree(checkout, 'stoic-1', 'stoic-1-not-12'))?.branch).toBe('stoic-1-not-12');
    expect(await agentWorktree(checkout, 'stoic-12', NAME)).toEqual(old);
    rmSync(old.cwd, { recursive: true });
    expect(await agentWorktree(checkout, 'stoic-12', NAME)).toEqual(old);
    expect(await gitAsync(checkout, 'branch', '--list', 'stoic-12*', '--format=%(refname:short)')).toBe('stoic-12');
  });

  test('keeps the agent in the folder of the app, when the app is a folder of the repository', async () => {
    const { checkout, author } = repos();
    await pushAsync(author, { 'app-loto/package.json': '{}' });
    await gitAsync(checkout, 'pull', '--quiet', '--ff-only');
    const worktree = await agentWorktree(join(checkout, 'app-loto'), 'loto-3', 'loto-3-faster-draws');
    expect(worktree?.cwd).toBe(join(realpathSync(checkout), '.claude/worktrees/loto-3-faster-draws/app-loto'));
  });

  test('is cut from the commit the repository is on when it has no origin', async () => {
    const repo = tempDir();
    await gitAsync(repo, 'init', '--quiet', '--initial-branch=main');
    const head = await commitAsync(repo, { 'README.md': 'local only' });
    const worktree = await agentWorktree(repo, 'stoic-12', NAME);
    expect(worktree?.branch).toBe(NAME);
    expect(await gitAsync(worktree?.cwd ?? repo, 'rev-parse', 'HEAD')).toBe(head);
  });

  // Alone: git refusing the worktree while the other tests run git makes Bun 1.3 lose the exit of one of theirs.
  test.serial('is none for a folder in no repository, and says what git refused', async () => {
    const folder = tempDir();
    mkdirSync(join(folder, 'stoic.ui'));
    expect(await agentWorktree(folder, 'stoic-12', NAME)).toBeNull();
    const { checkout } = repos();
    await gitAsync(checkout, 'checkout', '--quiet', '-b', 'stoic-12');
    writeFileSync(join(checkout, 'README.md'), 'on the branch of the ticket');
    expect(agentWorktree(checkout, 'stoic-12', NAME)).rejects.toThrow(/git made no worktree for the agent: .*stoic-12/);
  });
});
