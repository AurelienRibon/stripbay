import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { StripbayError } from '../core/errors';
import type { Worktree } from '../core/launch';
import { CommandError, run } from '../update/run';
import { readTarget } from './target';
import { pathOf, worktreeEntries } from './tidy';

// Where an agent launched on a ticket works: a git worktree of its own, so that no session ever touches
// the checkout the others share.

const WORKTREES = '.claude/worktrees';

// The worktree of the ticket `id` (bay-40) in the repository `folder` is in, under <repository>/.claude/worktrees.
// One the ticket already has, named `id` or `id-<words>`, is taken as it is: an agent launched again on a ticket
// finds what the previous one left, whatever its title became. Else a new one named `name`, on the branch <name>,
// cut from the default branch as it is now (freshBase).
// Null when the folder is in no repository (several repositories side by side, or none).
export async function agentWorktree(folder: string, id: string, name: string): Promise<Worktree | null> {
  const checkout = await checkoutOf(folder);
  if (!checkout) return null;
  const refused = refuseWith('git made no worktree for the agent');
  const root = ownWorktree(checkout.root, id) ?? (await addWorktree(checkout.root, id, name).catch(refused));
  return { cwd: resolve(root, checkout.prefix), branch: (await git(root, 'branch', '--show-current')) || null };
}

// What agents left of the ticket `id` in a repository: the worktrees and branches named after it, as an agent
// launched again would find them, and a worktree on such a branch. The main checkout is never part of it, nor the
// branch it is on.
export interface TicketWork {
  root: string; // the main checkout
  worktrees: string[];
  branches: string[];
}

// `root`: the main checkout of the repository (mainCheckout).
export async function findTicketWork(root: string, id: string): Promise<TicketWork> {
  await git(root, 'worktree', 'prune');
  const [main = [], ...linked] = await worktreeEntries(root);
  const own = (entry: string[]) => {
    const branch = branchOf(entry);
    const path = pathOf(entry);
    const named = dirname(path).endsWith(`/${WORKTREES}`) && isOwnName(basename(path), id);
    return named || (branch !== null && isOwnName(branch, id));
  };
  const branches = (await git(root, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/')).split('\n');
  return {
    root,
    worktrees: linked.filter(own).map(pathOf),
    branches: branches.filter((branch) => isOwnName(branch, id) && branch !== branchOf(main)),
  };
}

// By force, uncommitted changes and commits included: the owner starts the ticket over. Returns what went, in
// words.
export async function removeTicketWork({ root, worktrees, branches }: TicketWork): Promise<string[]> {
  const refused = refuseWith('git kept the work of the ticket');
  for (const worktree of worktrees) await git(root, 'worktree', 'remove', '--force', worktree).catch(refused);
  for (const branch of branches) await git(root, 'branch', '--quiet', '-D', branch).catch(refused);
  return [...worktrees.map((worktree) => `the worktree ${worktree}`), ...branches.map((name) => `the branch ${name}`)];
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

function ownWorktree(repository: string, id: string): string | null {
  const worktrees = join(repository, WORKTREES);
  const own = existsSync(worktrees) ? readdirSync(worktrees).find((entry) => isOwnName(entry, id)) : undefined;
  return own ? join(worktrees, own) : null;
}

// A branch of the ticket that outlived its worktree keeps its commits: it is checked out again, not cut anew.
// Pruning first forgets a worktree whose folder was deleted by hand, which git would refuse to make again.
async function addWorktree(repository: string, id: string, name: string): Promise<string> {
  await git(repository, 'worktree', 'prune');
  const branch = await ownBranch(repository, id);
  const worktree = join(repository, WORKTREES, branch ?? name);
  if (branch) {
    await git(repository, 'worktree', 'add', '--quiet', worktree, branch);
    return worktree;
  }
  // No upstream: a push from the new branch must never go to the default branch.
  await git(repository, 'worktree', 'add', '--quiet', '--no-track', '-b', name, worktree, await freshBase(repository));
  return worktree;
}

async function ownBranch(repository: string, id: string): Promise<string | null> {
  const branches = await git(repository, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/');
  return branches.split('\n').find((branch) => isOwnName(branch, id)) ?? null;
}

// The name of a worktree or branch made for the ticket: its id, alone or followed by words. bay-4 is not
// bay-40, and a name with a slash would be no folder of its own.
export function isOwnName(name: string, id: string): boolean {
  return name === id || (name.startsWith(`${id}-`) && !name.includes('/'));
}

// The default branch the work goes into (target.ts). That of origin where pull requests open is fetched now: a fetch
// that fails leaves it as last fetched, still a base to cut from (offline, or another fetch moves the same ref at
// that moment: a merged pull request pulls the checkout of its app as an agent is launched in it). Elsewhere the
// local one, where Stripbay merges the work. In a repository with neither, the commit it is on.
async function freshBase(root: string): Promise<string> {
  const target = await readTarget(root);
  if (!target) return 'HEAD';
  if (target.remote) await git(root, 'fetch', '--quiet', 'origin', target.branch).catch(() => {});
  return target.base;
}

// With what git says: a branch checked out somewhere else.
function refuseWith(what: string): (error: unknown) => never {
  return (error) => {
    if (!(error instanceof CommandError)) throw error;
    throw new StripbayError('failed', `${what}: ${error.message}`, error.output);
  };
}

function branchOf(entry: string[]): string | null {
  const line = entry.find((text) => text.startsWith(BRANCH_LINE));
  return line ? line.slice(BRANCH_LINE.length) : null;
}

const BRANCH_LINE = 'branch refs/heads/';

async function git(dir: string, ...args: string[]): Promise<string> {
  return (await run(['git', ...args], dir)).trim();
}
