import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { readCaller } from '../src/core/context';
import { NO_LIVE, tempDir } from './helpers';

describe('readCaller', () => {
  const sessionId = process.env.CLAUDE_CODE_SESSION_ID;
  beforeEach(() => void (process.env.CLAUDE_CODE_SESSION_ID = 's1'));
  afterEach(() => {
    if (sessionId === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = sessionId;
  });

  test('places an agent working in a linked worktree in the same folder of the main checkout', () => {
    const main = repo();
    const worktree = join(main, '.claude/worktrees/glitch');
    git(main, 'worktree', 'add', '--quiet', '-b', 'fix/glitch', worktree);
    mkdirSync(join(worktree, 'web'));
    expect(readCaller(NO_LIVE, worktree)).toMatchObject({ sessionId: 's1', cwd: main, branch: 'fix/glitch' });
    expect(readCaller(NO_LIVE, join(worktree, 'web'))).toMatchObject({ cwd: join(main, 'web') });
  });

  test('keeps the folder of an agent in the main checkout or outside any repository', () => {
    const main = repo();
    mkdirSync(join(main, 'web'));
    expect(readCaller(NO_LIVE, main)).toMatchObject({ cwd: main, branch: 'main' });
    expect(readCaller(NO_LIVE, join(main, 'web'))).toMatchObject({ cwd: join(main, 'web') });
    const elsewhere = realpathSync(tempDir());
    expect(readCaller(NO_LIVE, elsewhere)).toMatchObject({ cwd: elsewhere, branch: null });
  });
});

// A repository with one commit on main, at its physical path (as process.cwd() gives it).
function repo(): string {
  const dir = realpathSync(tempDir());
  git(dir, 'init', '--quiet', '--initial-branch=main');
  git(dir, 'commit', '--quiet', '--allow-empty', '-m', 'Start');
  return dir;
}

// The owner's git configuration (signing, hooks, templates) stays out of the test repositories.
function git(cwd: string, ...args: string[]): void {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'];
  const result = Bun.spawnSync(['git', ...identity, ...args], {
    cwd,
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
  });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.toString()}`);
}
