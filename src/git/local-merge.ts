import { CONFLICT } from '../core/pr-rules';
import { CommandError, run } from '../update/run';
import { worktreeOf } from './tidy';

// Merges the work of a branch into the default branch on this machine, for a repository Stripbay opens no pull
// request for (target.ts). One squashed commit, as GitHub makes it. It is made aside, then the default branch
// moves to it: a fast-forward of the checkout it is checked out in, which git refuses rather than overwrite a
// change there. Nothing is ever left half merged in a checkout.

export interface MergeMessage {
  subject: string;
  body: string; // may be empty
}

// What became of the merge: the commit it made, null when the default branch had all of it already, and the
// last commit of the branch it took. Else why it was not made.
export type LocalMerge = { merged: true; commit: string | null; head: string } | { merged: false; why: string };

export async function squashLocally(
  root: string,
  branch: string,
  into: string,
  message: MergeMessage,
): Promise<LocalMerge> {
  const head = await commitOf(root, `refs/heads/${branch}`);
  const base = await commitOf(root, `refs/heads/${into}`);
  if (!head) return { merged: false, why: `the branch ${branch} is gone` };
  if (!base) return { merged: false, why: `the branch ${into} is gone` };
  const tree = await mergedTree(root, base, head);
  if (!tree) return { merged: false, why: CONFLICT };
  if (tree === (await git(root, 'rev-parse', `${base}^{tree}`))) return { merged: true, commit: null, head };
  // Unsigned: signing may prompt, and nobody sits in front of the server.
  const command = ['git', 'commit-tree', '--no-gpg-sign', tree, '-p', base, ...messageArgs(message)];
  const commit = (await run(command, root, await signatureOf(root, head))).trim();
  const refused = await moveBranch(root, into, base, commit);
  return refused ? { merged: false, why: refused } : { merged: true, commit, head };
}

// The tree of the default branch with the work of the branch on it, null when they conflict. Made in the object
// store only: no checkout is touched.
async function mergedTree(root: string, base: string, head: string): Promise<string | null> {
  try {
    return (await git(root, 'merge-tree', '--write-tree', '--no-messages', base, head)).split('\n')[0] ?? null;
  } catch (error) {
    if (error instanceof CommandError && /^[0-9a-f]{40,}$/m.test(error.output)) return null; // exit 1: conflicts
    throw error;
  }
}

// The default branch moves from `base` to `commit`. Checked out somewhere, that checkout fast-forwards: changes
// made there by hand stay, and git refuses when the merge would overwrite one. Nowhere, the ref alone moves,
// unless it moved meanwhile. Returns why it did not move.
async function moveBranch(root: string, into: string, base: string, commit: string): Promise<string | null> {
  const checkout = await worktreeOf(root, into);
  try {
    if (checkout) await git(checkout, 'merge', '--ff-only', '--quiet', commit);
    else await git(root, 'update-ref', `refs/heads/${into}`, commit, base);
    return null;
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    return refusal(error.output, checkout ?? `the branch ${into}`);
  }
}

// "files changed by hand in /x would be overwritten: a.txt, new.txt", from what git says when it refuses.
function refusal(output: string, where: string): string {
  const files = output
    .split('\n')
    .filter((line) => line.startsWith('\t'))
    .map((line) => line.trim());
  if (/would be overwritten/.test(output) && files.length) {
    return `files changed by hand in ${where} would be overwritten: ${files.join(', ')}`;
  }
  return `git did not update ${where}: ${output.split('\n')[0] ?? ''}`;
}

// The merge is signed like the work it carries: git asks for a name nobody may have set on this machine.
async function signatureOf(root: string, head: string): Promise<Record<string, string>> {
  const [name = '', email = ''] = (await git(root, 'log', '-1', '--format=%an%n%ae', head)).split('\n');
  return { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email };
}

function messageArgs({ subject, body }: MergeMessage): string[] {
  return ['-m', subject, ...(body.trim() ? ['-m', body.trim()] : [])];
}

async function commitOf(root: string, ref: string): Promise<string | null> {
  return git(root, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`).catch(() => null);
}

async function git(dir: string, ...args: string[]): Promise<string> {
  return (await run(['git', ...args], dir)).trim();
}
