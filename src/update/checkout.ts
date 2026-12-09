import { resolve } from 'node:path';
import { embeddedFiles } from '../binary/embedded';
import { packagedApp } from '../desktop/app';
import { CommandError, run } from './run';

// How a checkout follows origin/main: the server's own, and those of the apps whose work Stripbay merges.

// What a pull did to a checkout. `kept`: the owner's own work keeps it where it is, on purpose (another branch,
// uncommitted changes, commits of its own). `failed`: git could not do it.
export type Pull =
  | { state: 'current' } // on origin/main already, or nothing known of origin/main
  | { state: 'pulled'; from: string; to: string }
  | { state: 'kept' | 'failed'; why: string };

const MAIN = 'main';
const REMOTE_MAIN = `refs/remotes/origin/${MAIN}`;

// What works on each checkout, one at a time: two pulls at once fight over git's locks, and an update must not see
// its checkout move while it builds from it.
const working = new Map<string, Promise<unknown>>();

export type PullHere = (onFetchFailed?: (output: string) => void) => Promise<Pull>;

// Brings a checkout on main to origin/main, by a fast-forward only: it never forces. Offline, it works with what
// was last fetched, and tells what the fetch said. A pull asked while the checkout is busy waits for it, then finds
// what it left.
export function pullMain(dir: string, onFetchFailed: (output: string) => void = () => {}): Promise<Pull> {
  return inTurn(dir, () => pullNow(dir, onFetchFailed));
}

// Runs `work` on a checkout nothing else moves meanwhile: the self-update, from the commit in service to the new one
// built and in place. `work` pulls the checkout with the function it is given.
export function holdCheckout<T>(dir: string, work: (pull: PullHere) => Promise<T>): Promise<T> {
  return inTurn(dir, () => work((onFetchFailed = () => {}) => pullNow(dir, onFetchFailed)));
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

// The checkout a server keeps up to date, or null when it must leave it alone: STRIPBAY_SELF_UPDATE=off, a linked
// worktree (an agent's, under .claude/worktrees), no repository. From the sources, the checkout at `root` it runs
// from. From a binary, the one its Stripbay.app follows: none for the app people download, nor for a binary on
// its own.
export async function selfUpdateRoot(root: string): Promise<string | null> {
  if (process.env.STRIPBAY_SELF_UPDATE === 'off') return null;
  const embedded = embeddedFiles();
  const checkout = embedded ? packagedApp() && embedded.checkout : root;
  return checkout ? mainWorktree(checkout) : null;
}

// `dir` when it is the main worktree of a repository, null for a linked one or no repository.
export async function mainWorktree(dir: string): Promise<string | null> {
  try {
    const [gitDir, commonDir] = await Promise.all([
      git(dir, 'rev-parse', '--absolute-git-dir'),
      git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'),
    ]);
    return gitDir === commonDir ? dir : null;
  } catch {
    return null;
  }
}

// Never rejects: a git error is a `failed` pull.
async function pullNow(dir: string, onFetchFailed: (output: string) => void): Promise<Pull> {
  try {
    const branch = await git(dir, 'branch', '--show-current'); // empty on a detached HEAD
    if (branch !== MAIN) {
      return kept(`the main checkout is on ${branch ? `branch ${branch}` : 'a detached commit'}, not on ${MAIN}`);
    }
    await git(dir, 'fetch', '--quiet', 'origin', MAIN).catch((error: unknown) =>
      onFetchFailed(error instanceof CommandError ? error.output : String(error)),
    );
    const remote = await git(dir, 'rev-parse', '--verify', '--quiet', REMOTE_MAIN).catch(() => null);
    if (remote === null || (await isAncestor(dir, remote, 'HEAD'))) return { state: 'current' };
    if (await isDirty(dir)) return kept('the main checkout has uncommitted changes');
    if (!(await isAncestor(dir, 'HEAD', remote))) return kept(`${MAIN} has local commits that are not on origin`);
    const from = await headOf(dir);
    await git(dir, 'merge', '--ff-only', '--quiet', remote);
    return { state: 'pulled', from, to: remote };
  } catch (error) {
    return { state: 'failed', why: error instanceof Error ? error.message : String(error) };
  }
}

// After what was asked before, whether it worked or not.
function inTurn<T>(dir: string, work: () => Promise<T>): Promise<T> {
  const key = resolve(dir);
  const queued = (working.get(key) ?? Promise.resolve()).catch(() => {}).then(work);
  working.set(key, queued);
  return queued.finally(() => {
    if (working.get(key) === queued) working.delete(key);
  });
}

function kept(why: string): Pull {
  return { state: 'kept', why };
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
