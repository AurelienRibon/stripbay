import { CommandError, run } from './run';

// How a checkout follows origin/main: the server's own, and those of the apps whose work Docket merges.

const MAIN = 'main';
const REMOTE_MAIN = `refs/remotes/origin/${MAIN}`;

// Brings a checkout on main to origin/main, by a fast-forward only: it never forces. Returns why it stays
// where it is (another branch, uncommitted changes, commits of its own, a git error), null when it is on
// origin/main or has none. Offline, it works with what was last fetched, and tells what the fetch said.
export async function pullMain(
  dir: string,
  onFetchFailed: (output: string) => void = () => {},
): Promise<string | null> {
  try {
    const branch = await git(dir, 'branch', '--show-current'); // empty on a detached HEAD
    if (branch !== MAIN) {
      return `the main checkout is on ${branch ? `branch ${branch}` : 'a detached commit'}, not on ${MAIN}`;
    }
    await git(dir, 'fetch', '--quiet', 'origin', MAIN).catch((error: unknown) =>
      onFetchFailed(error instanceof CommandError ? error.output : String(error)),
    );
    const remote = await git(dir, 'rev-parse', '--verify', '--quiet', REMOTE_MAIN).catch(() => null);
    if (remote === null || (await isAncestor(dir, remote, 'HEAD'))) return null;
    if (await isDirty(dir)) return 'the main checkout has uncommitted changes';
    if (!(await isAncestor(dir, 'HEAD', remote))) return `${MAIN} has local commits that are not on origin`;
    await git(dir, 'merge', '--ff-only', '--quiet', remote);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export async function headOf(dir: string): Promise<string> {
  return git(dir, 'rev-parse', 'HEAD');
}

// The commits from `from` (excluded) to `to`, one line each, the latest first.
export async function commitsBetween(dir: string, from: string, to: string): Promise<string> {
  return git(dir, 'log', '--oneline', '--no-decorate', `${from}..${to}`);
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

// Tracked files only: an untracked file never stops a fast-forward that does not create it.
async function isDirty(dir: string): Promise<boolean> {
  return (await git(dir, 'status', '--porcelain', '--untracked-files=no')) !== '';
}

async function isAncestor(dir: string, ancestor: string, commit: string): Promise<boolean> {
  return git(dir, 'merge-base', '--is-ancestor', ancestor, commit).then(
    () => true,
    () => false,
  );
}

async function git(dir: string, ...args: string[]): Promise<string> {
  return (await run(['git', ...args], dir)).trim();
}
