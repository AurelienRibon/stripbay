import { StripbayError } from '../core/errors';
import { CommandError, run } from '../update/run';

// The branch an agent works on, as `stripbay done` needs it to open its pull request.

export interface WorkBranch {
  root: string; // the checkout it is checked out in
  name: string;
  remote: RemoteRepo; // where origin lives
}

export interface RemoteRepo {
  host: string; // github.com
  repo: string; // <owner>/<repo>
}

// Why a folder has no branch to open a pull request from, to read after "no pull request: ".
export interface NoWorkBranch {
  why: string;
}

// The branch the folder is on, when a pull request can be opened from it: a branch of its own, with commits
// the default branch of origin does not have. `merged`: the commits pull requests already merged ended on. A
// branch still on one of them was squashed into the default branch, and has nothing more to deliver.
export async function readWorkBranch(
  cwd: string,
  merged: ReadonlySet<string> = new Set(),
): Promise<WorkBranch | NoWorkBranch> {
  const root = await git(cwd, 'rev-parse', '--show-toplevel').catch(() => null);
  if (!root) return { why: 'this folder is in no git repository' };
  const name = await git(root, 'branch', '--show-current');
  if (!name) return { why: 'the checkout is on a detached commit' };
  const remote = parseRemoteUrl((await git(root, 'config', '--get', 'remote.origin.url').catch(() => null)) ?? '');
  if (!remote) return { why: 'the repository has no origin to open one on' };
  const base = await defaultBranch(root);
  if (!base) return { why: 'origin has no default branch' };
  if (base === `origin/${name}`) return { why: `the checkout is on the default branch ${name}` };
  const ahead = Number(await git(root, 'rev-list', '--count', `${base}..HEAD`));
  if (ahead === 0) return { why: `the branch ${name} has no commit of its own` };
  const head = await git(root, 'rev-parse', 'HEAD');
  return merged.has(head) ? { why: `the branch ${name} is merged already` } : { root, name, remote };
}

// Paths with changes that are in no commit: modified, staged, or new and not ignored.
export async function uncommittedPaths(root: string): Promise<string[]> {
  const status = await run(['git', 'status', '--porcelain'], root);
  return status
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3));
}

// Pushes the branch to origin under its own name, and has it follow that one from now on.
export async function pushBranch(branch: WorkBranch): Promise<void> {
  try {
    await run(['git', 'push', '--quiet', '--set-upstream', 'origin', branch.name], branch.root);
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    throw new StripbayError('failed', `git push refused the branch ${branch.name}: ${error.output}`);
  }
}

// Reads https://github.com/acme/storm.git, git@github.com:acme/storm.git and ssh://git@github.com/acme/storm.
// Null for a path or anything else that names no <owner>/<repo> on a host.
export function parseRemoteUrl(url: string): RemoteRepo | null {
  const match = /^(?:https?:\/\/|ssh:\/\/)?(?:[^@/\s]+@)?([^/:\s]+)[/:]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(
    url.trim(),
  );
  if (!match?.[1] || !match[2] || !match[1].includes('.')) return null;
  return { host: match[1].toLowerCase(), repo: match[2].toLowerCase() };
}

// "origin/main": what origin says its default branch is, else the usual names.
async function defaultBranch(root: string): Promise<string | null> {
  const head = await git(root, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD').catch(() => null);
  if (head) return head;
  for (const name of ['origin/main', 'origin/master']) {
    if (await git(root, 'rev-parse', '--verify', '--quiet', `refs/remotes/${name}`).catch(() => null)) return name;
  }
  return null;
}

async function git(dir: string, ...args: string[]): Promise<string> {
  return (await run(['git', ...args], dir)).trim();
}
