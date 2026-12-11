import { basename, dirname, sep } from 'node:path';
import { run } from '../update/run';
import { parseRemoteUrl, type RemoteRepo } from './target';

// What a pull request left in a repository once its work is over: a worktree, its branch, the branch on
// origin. Removed with the same care a person would take: nothing uncommitted, nothing unpushed, ever lost.

export interface BranchWork {
  root: string; // the main checkout of the repository
  branch: string;
  worktree: string | null; // the folder the branch is checked out in
  local: boolean; // the repository has the branch
}

// Where the branch lives in the repository the folder is in. Null when the folder is in no repository, or in one
// of another origin than the pull request: nothing there belongs to it. `origin` null for a branch merged on
// this machine, of the repository the folder is in. Pruning first forgets a worktree whose folder was deleted by
// hand.
export async function findBranchWork(
  folder: string,
  origin: RemoteRepo | null,
  branch: string,
): Promise<BranchWork | null> {
  const root = await mainCheckout(folder);
  if (!root) return null;
  const remote = parseRemoteUrl((await git(root, 'config', '--get', 'remote.origin.url').catch(() => null)) ?? '');
  if (origin && (remote?.host !== origin.host || remote.repo !== origin.repo)) return null;
  await git(root, 'worktree', 'prune');
  const local =
    (await git(root, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).catch(() => null)) !== null;
  return { root, branch, worktree: await worktreeOf(root, branch), local };
}

// Why what the branch left must stay, null when it can go. `head` is the last commit merged, and
// `keepBranch` leaves the branch itself alone: only its worktree is in question then.
export async function whyKeep(work: BranchWork, head: string | null, keepBranch: boolean): Promise<string | null> {
  if (work.worktree === work.root) return `the main checkout is on the branch ${work.branch}`;
  if (work.worktree && (await git(work.worktree, 'status', '--porcelain')) !== '') {
    return `uncommitted changes in ${work.worktree}`;
  }
  // git sees a worktree made inside this one, in a folder it ignores, as nothing: removing this one would take
  // it along.
  const inside = work.worktree ? (await worktrees(work.root)).filter(isInside(work.worktree)) : [];
  if (inside.length > 1) return `another worktree lives inside ${work.worktree}`;
  if (keepBranch || !work.local) return null;
  const reached = head !== null && (await isAncestor(work.root, `refs/heads/${work.branch}`, head));
  return reached ? null : `the branch ${work.branch} has commits that were never merged`;
}

// Removes the worktree, then the branch here and on origin unless it is kept. The branch on origin goes only
// while it is still on the last commit of the pull request. Returns what was removed, in words.
export async function removeBranchWork(work: BranchWork, head: string | null, keepBranch: boolean): Promise<string[]> {
  const removed: string[] = [];
  if (work.worktree) {
    await git(work.root, 'worktree', 'remove', work.worktree);
    removed.push(`the worktree ${work.worktree}`);
  }
  if (keepBranch) return removed;
  if (work.local) {
    await git(work.root, 'branch', '--quiet', '-D', work.branch);
    removed.push(`the branch ${work.branch}`);
  }
  if (head !== null && (await removeFromOrigin(work, head))) removed.push('its branch on origin');
  return removed;
}

// Deleted on origin only if it is still on that commit there: a push that landed since is never lost. GitHub
// usually deleted it with the merge: the copy of it kept here goes too.
async function removeFromOrigin(work: BranchWork, head: string): Promise<boolean> {
  const lease = `--force-with-lease=refs/heads/${work.branch}:${head}`;
  const deleted = await git(work.root, 'push', '--quiet', lease, 'origin', '--delete', work.branch).then(
    () => true,
    () => false,
  );
  if (!deleted) await git(work.root, 'update-ref', '-d', `refs/remotes/origin/${work.branch}`).catch(() => null);
  return deleted;
}

// The main checkout of the repository the folder is in, whether the folder is in it or in a linked worktree.
export async function mainCheckout(folder: string): Promise<string | null> {
  const commonDir = await git(folder, 'rev-parse', '--path-format=absolute', '--git-common-dir').catch(() => null);
  return commonDir && basename(commonDir) === '.git' ? dirname(commonDir) : null;
}

// The folder the branch is checked out in, the main checkout included.
export async function worktreeOf(root: string, branch: string): Promise<string | null> {
  const entry = (await worktreeEntries(root)).find((lines) => lines.includes(`branch refs/heads/${branch}`));
  return entry ? pathOf(entry) : null;
}

// The folders of every worktree of the repository, the main checkout first.
async function worktrees(root: string): Promise<string[]> {
  return (await worktreeEntries(root)).map(pathOf);
}

// What git says of each worktree, the main checkout first: "worktree <path>", then its commit and its branch.
export async function worktreeEntries(root: string): Promise<string[][]> {
  const listed = await git(root, 'worktree', 'list', '--porcelain');
  return listed.split('\n\n').map((entry) => entry.split('\n'));
}

export function pathOf(entry: string[]): string {
  return (entry[0] ?? '').replace(/^worktree /, '');
}

// Whether a path is the folder or inside it.
function isInside(folder: string): (path: string) => boolean {
  return (path) => path === folder || path.startsWith(`${folder}${sep}`);
}

// False too when the repository does not have one of the commits.
async function isAncestor(dir: string, ancestor: string, commit: string): Promise<boolean> {
  return git(dir, 'merge-base', '--is-ancestor', ancestor, commit).then(
    () => true,
    () => false,
  );
}

async function git(dir: string, ...args: string[]): Promise<string> {
  return (await run(['git', ...args], dir)).trim();
}
