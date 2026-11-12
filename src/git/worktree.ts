import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DocketError } from '../core/errors';
import type { Worktree } from '../core/launch';
import { CommandError, run } from '../update/run';

// Where an agent launched on a ticket works: a git worktree of its own, so that no session ever touches
// the checkout the others share.

const WORKTREES = '.claude/worktrees';

// The worktree <repository>/.claude/worktrees/<name> of the repository `folder` is in, on the branch
// <name>, cut from the default branch of origin as it is now. One that is already there is taken as it
// is: an agent launched again on a ticket finds what the previous one left.
// Null when the folder is in no repository (several repositories side by side, or none).
export async function agentWorktree(folder: string, name: string): Promise<Worktree | null> {
  const checkout = await checkoutOf(folder);
  if (!checkout) return null;
  const root = join(checkout.root, WORKTREES, name);
  if (!existsSync(root)) await addWorktree(checkout.root, root, name).catch(refuse);
  return { cwd: resolve(root, checkout.prefix), branch: (await git(root, 'branch', '--show-current')) || null };
}

interface Checkout {
  root: string;
  prefix: string; // path of the folder inside it, empty at the root
}

async function checkoutOf(folder: string): Promise<Checkout | null> {
  const lines = await git(folder, 'rev-parse', '--show-toplevel', '--show-prefix').catch(() => null);
  const [root, prefix = ''] = lines?.split('\n') ?? [];
  return root ? { root, prefix } : null;
}

// A branch that outlived its worktree keeps its commits: it is checked out again, not cut anew. Pruning
// first forgets a worktree whose folder was deleted by hand, which git would refuse to make again.
async function addWorktree(root: string, worktree: string, branch: string): Promise<void> {
  await git(root, 'worktree', 'prune');
  if (await hasBranch(root, branch)) {
    await git(root, 'worktree', 'add', '--quiet', worktree, branch);
    return;
  }
  // No upstream: a push from the new branch must never go to the default branch.
  await git(root, 'worktree', 'add', '--quiet', '--no-track', '-b', branch, worktree, await freshBase(root));
}

async function hasBranch(root: string, branch: string): Promise<boolean> {
  return git(root, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).then(
    () => true,
    () => false,
  );
}

// The default branch of origin, fetched now. In a repository that has none, the commit it is on.
async function freshBase(root: string): Promise<string> {
  const remoteHead = await git(root, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD').catch(
    () => null,
  );
  if (!remoteHead) return 'HEAD';
  await git(root, 'fetch', '--quiet', 'origin', remoteHead.replace(/^origin\//, ''));
  return remoteHead;
}

// With what git says: a fetch that failed, a branch checked out somewhere else.
function refuse(error: unknown): never {
  if (!(error instanceof CommandError)) throw error;
  throw new DocketError('failed', `git made no worktree for the agent: ${error.message}`);
}

async function git(dir: string, ...args: string[]): Promise<string> {
  return (await run(['git', ...args], dir)).trim();
}
