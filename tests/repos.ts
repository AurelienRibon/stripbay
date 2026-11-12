import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tempDir } from './helpers';

// Real git repositories for tests: an origin, a checkout of it, and an author pushing to main.
export interface Repos {
  checkout: string;
  author: string;
}

export function repos(): Repos {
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
export function push(author: string, files: Record<string, string>): string {
  const sha = commit(author, files);
  git(author, 'push', '--quiet', 'origin', 'main');
  return sha;
}

export function commit(repo: string, files: Record<string, string>): string {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '-m', `Change ${Object.keys(files).join(', ')}`);
  return git(repo, 'rev-parse', 'HEAD');
}

// The owner's git configuration (signing, hooks, templates) stays out of the test repositories.
export function git(cwd: string, ...args: string[]): string {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'];
  const result = Bun.spawnSync(['git', ...identity, ...args], {
    cwd,
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
  });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}
