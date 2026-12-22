import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tempDir } from './helpers';

// Real git repositories for tests: an origin, a checkout of it, and an author pushing to main.
export interface Repos {
  checkout: string;
  author: string;
}

// A copy of one set built once per run: building takes a dozen git commands, copying none.
export function repos(): Repos {
  const built = templateRepos();
  const dir = tempDir();
  cpSync(built, dir, { recursive: true });
  const [author, checkout] = [join(dir, 'author'), join(dir, 'checkout')];
  for (const clone of [author, checkout]) moveOrigin(clone, join(built, ORIGIN), join(dir, ORIGIN));
  return { checkout, author };
}

// Has the checkout's origin read as the repository `url` of a host, while git still reaches the local one: Stripbay
// delivers its work as a pull request (git/target.ts). Otherwise it merges it on this machine.
export async function onHost(checkout: string, url: string): Promise<void> {
  const origin = join(dirname(checkout), ORIGIN);
  await gitAsync(checkout, 'config', `url.${origin}.insteadOf`, `${url}.git`);
  await gitAsync(checkout, 'remote', 'set-url', 'origin', `${url}.git`);
}

// Commits the files on main and pushes them to origin. Returns the new commit.
export function push(author: string, files: Record<string, string>): string {
  const sha = commit(author, files);
  git(author, 'push', '--quiet', 'origin', 'main');
  return sha;
}

export function commit(repo: string, files: Record<string, string>): string {
  writeFiles(repo, files);
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '-m', messageOf(files));
  return git(repo, 'rev-parse', 'HEAD');
}

// The owner's git configuration (signing, hooks, templates) stays out of the test repositories.
export function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(['git', ...IDENTITY, ...args], { cwd, env: gitEnv() });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}

// The same three, letting the event loop run meanwhile: concurrent tests then wait on git together.
export async function pushAsync(author: string, files: Record<string, string>): Promise<string> {
  const sha = await commitAsync(author, files);
  await gitAsync(author, 'push', '--quiet', 'origin', 'main');
  return sha;
}

export async function commitAsync(repo: string, files: Record<string, string>): Promise<string> {
  writeFiles(repo, files);
  await gitAsync(repo, 'add', '--all');
  await gitAsync(repo, 'commit', '--quiet', '-m', messageOf(files));
  return gitAsync(repo, 'rev-parse', 'HEAD');
}

export async function gitAsync(cwd: string, ...args: string[]): Promise<string> {
  const child = Bun.spawn(['git', ...IDENTITY, ...args], { cwd, env: gitEnv(), stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(' ')}: ${stderr}`);
  return stdout.trim();
}

const ORIGIN = 'origin.git';
const IDENTITY = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'];

let template: string | null = null;

function templateRepos(): string {
  template ??= buildRepos();
  return template;
}

function buildRepos(): string {
  const dir = tempDir();
  const [origin, author, checkout] = [join(dir, ORIGIN), join(dir, 'author'), join(dir, 'checkout')];
  git(dir, 'init', '--quiet', '--bare', '--initial-branch=main', origin);
  git(dir, 'clone', '--quiet', origin, author);
  git(author, 'checkout', '--quiet', '-b', 'main');
  push(author, { 'README.md': 'stripbay', 'package.json': '{"v":1}', 'web/bun.lock': 'v1' });
  git(dir, 'clone', '--quiet', origin, checkout);
  return dir;
}

// A clone names its origin by its absolute path: a copied clone pushes to the copied origin.
function moveOrigin(clone: string, from: string, to: string): void {
  const config = join(clone, '.git/config');
  writeFileSync(config, readFileSync(config, 'utf8').replaceAll(from, to));
}

function writeFiles(repo: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
}

function messageOf(files: Record<string, string>): string {
  return `Change ${Object.keys(files).join(', ')}`;
}

function gitEnv(): Record<string, string | undefined> {
  return { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
}
