import { StripbayError } from '../core/errors';
import type { RepoRef } from '../core/pr-sync';
import { CommandError, run } from '../update/run';
import { readTarget } from './target';

// The branch an agent works on, as `stripbay done` needs it to deliver the work: a pull request on GitHub or GitLab,
// a merge into the default branch anywhere else.

export interface WorkBranch {
  root: string; // the checkout it is checked out in
  name: string;
  remote: RepoRef | null; // origin, where its pull request opens. Null: Stripbay merges it here
  into: string; // the default branch the work goes into: main
}

// Why a folder has no branch of work to deliver, to read after "no pull request: ".
export interface NoWorkBranch {
  why: string;
}

// The branch the folder is on, when it has work to deliver: a branch of its own, with commits the default
// branch does not have (that of origin where pull requests open, the local one elsewhere). `merged`: the commits
// deliveries already merged ended on. A branch still on one of them was squashed into the default branch, and has
// nothing more to deliver.
export async function readWorkBranch(
  cwd: string,
  merged: ReadonlySet<string> = new Set(),
): Promise<WorkBranch | NoWorkBranch> {
  const root = await git(cwd, 'rev-parse', '--show-toplevel').catch(() => null);
  if (!root) return { why: 'this folder is in no git repository' };
  const name = await git(root, 'branch', '--show-current');
  if (!name) return { why: 'the checkout is on a detached commit' };
  const target = await readTarget(root);
  if (!target) return { why: 'the repository has no default branch to deliver into' };
  if (target.branch === name) return { why: `the checkout is on the default branch ${name}` };
  const ahead = Number(await git(root, 'rev-list', '--count', `${target.base}..HEAD`));
  if (ahead === 0) return { why: `the branch ${name} has no commit of its own` };
  const head = await git(root, 'rev-parse', 'HEAD');
  if (merged.has(head)) return { why: `the branch ${name} is merged already` };
  return { root, name, remote: target.remote, into: target.branch };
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

async function git(dir: string, ...args: string[]): Promise<string> {
  return (await run(['git', ...args], dir)).trim();
}
