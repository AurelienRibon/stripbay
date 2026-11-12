import { run } from './run';

// What the updater asks git about the checkout the server runs from.

export const MAIN = 'main';
const REMOTE_MAIN = `refs/remotes/origin/${MAIN}`;

export async function headOf(dir: string): Promise<string> {
  return git(dir, 'rev-parse', 'HEAD');
}

// Empty on a detached HEAD.
export async function branchOf(dir: string): Promise<string> {
  return git(dir, 'branch', '--show-current');
}

// Tracked files only: an untracked file never stops a fast-forward that does not create it.
export async function isDirty(dir: string): Promise<boolean> {
  return (await git(dir, 'status', '--porcelain', '--untracked-files=no')) !== '';
}

export async function fetchMain(dir: string): Promise<void> {
  await git(dir, 'fetch', '--quiet', 'origin', MAIN);
}

// Null when the checkout has no origin/main.
export async function remoteHeadOf(dir: string): Promise<string | null> {
  return git(dir, 'rev-parse', '--verify', '--quiet', REMOTE_MAIN).catch(() => null);
}

export async function isAncestor(dir: string, ancestor: string, commit: string): Promise<boolean> {
  return git(dir, 'merge-base', '--is-ancestor', ancestor, commit).then(
    () => true,
    () => false,
  );
}

// To what was fetched: no second trip to the network.
export async function fastForward(dir: string): Promise<void> {
  await git(dir, 'merge', '--ff-only', '--quiet', REMOTE_MAIN);
}

export async function changedPaths(dir: string, from: string, to: string): Promise<string[]> {
  return (await git(dir, 'diff', '--name-only', from, to)).split('\n').filter(Boolean);
}

// The checkout a server running from `root` keeps up to date, or null when it must leave it alone:
// DOCKET_SELF_UPDATE=off, a linked worktree (an agent's, under .claude/worktrees), no repository.
export async function selfUpdateRoot(root: string): Promise<string | null> {
  if (process.env.DOCKET_SELF_UPDATE === 'off') return null;
  try {
    const [gitDir, commonDir] = await Promise.all([
      git(root, 'rev-parse', '--absolute-git-dir'),
      git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'),
    ]);
    return gitDir === commonDir ? root : null;
  } catch {
    return null;
  }
}

async function git(dir: string, ...args: string[]): Promise<string> {
  return (await run(['git', ...args], dir)).trim();
}
