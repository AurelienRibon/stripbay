import { resolve } from 'node:path';
import { StripbayError } from '../core/errors';
import { FORGE_NAMES, parsePrMessage, parsePrUrl, type Forge, type PrMessage } from '../core/pr-rules';
import { HostNotReady, type PrHost, type RepoRef } from '../core/pr-sync';
import { pushBranch, readWorkBranch, uncommittedPaths, type WorkBranch } from '../git/branch';
import { mainCheckout } from '../git/tidy';

// What `stripbay done` does with the work before it hands the ticket over. With origin on GitHub, or on a GitLab glab
// is logged in to, the branch the agent stands on is pushed, and gets its pull request. Anywhere else, Stripbay merges
// it on this machine once the owner approves (core/local-merges.ts).

// What became of the work: the pull request to link to the ticket, the branch to merge here, or why there is none.
export interface Delivery {
  url: string | null;
  local: LocalBranch | null;
  said: string; // "PR #12 opened: <url>", to print after the hand-over
}

// A branch to merge on this machine, with the --pr message that names its commit, if any.
export interface LocalBranch {
  root: string; // the main checkout of the repository
  branch: string;
  base: string; // main
  message: PrMessage | null;
}

const PATHS_NAMED = 5;

// Pushes the branch of `cwd` and opens its pull request with the message, or updates the one it has: its
// description too when a message is given. Without such a host, hands the branch over for Stripbay to merge. Nothing to
// deliver from a folder with no branch of work, or whose branch the ticket already merged (`merged`, the commits
// those merges ended on): the ticket went on after its merge without code, a deploy or a check.
export async function deliver(
  cwd: string,
  message: PrMessage | null,
  host: PrHost,
  merged: ReadonlySet<string> = new Set(),
): Promise<Delivery> {
  const branch = await readWorkBranch(cwd, merged);
  if ('why' in branch) {
    if (message) throw new StripbayError('invalid', `--pr has no pull request to open: ${branch.why}`);
    return { url: null, local: null, said: `No pull request: ${branch.why}.` };
  }
  refuseUncommitted(branch.root, await uncommittedPaths(branch.root));
  const { remote } = branch;
  if (!remote) return deliverHere(branch, message);
  const existing = await host.find(remote, branch.name).catch(refuseNotReady(remote, branch.name));
  if (!existing && !message) throw new StripbayError('invalid', missingMessage(branch.name));
  await pushBranch(branch);
  if (!existing && message) {
    const url = await host.open(remote, branch.name, message);
    return { url, local: null, said: `PR #${numberOf(url)} opened: ${url}` };
  }
  const pr = parsePrUrl(existing ?? '');
  if (!pr) {
    const forge = FORGE_NAMES[remote.forge];
    throw new StripbayError('failed', `${forge} gave no pull request URL for ${branch.name}: ${existing}`);
  }
  if (message) await host.edit(pr, message);
  return {
    url: pr.url,
    local: null,
    said: `Pushed to PR #${pr.number}${message ? ', title and description updated' : ''}: ${pr.url}`,
  };
}

// No host to push to: the branch stays here, and Stripbay squashes it into the default branch once the owner
// approves the ticket. The --pr message, if any, names that commit.
async function deliverHere(branch: WorkBranch, message: PrMessage | null): Promise<Delivery> {
  const root = (await mainCheckout(branch.root)) ?? branch.root;
  return {
    url: null,
    local: { root, branch: branch.name, base: branch.into, message },
    said: `No GitHub or GitLab, no pull request: Stripbay merges ${branch.name} into ${branch.into} once the owner approves.`,
  };
}

// --pr "<title>\n\n<description>" or --pr-file <path|->: the pull request, written like a commit message.
export async function readPrMessage(values: { pr?: string; 'pr-file'?: string }): Promise<PrMessage | null> {
  if (values.pr !== undefined && values['pr-file'] !== undefined) {
    throw new StripbayError('invalid', 'Use either --pr or --pr-file, not both');
  }
  const text = values['pr-file'] === undefined ? values.pr : await readFile(values['pr-file']);
  if (text === undefined) return null;
  const message = parsePrMessage(text);
  if (!message) throw new StripbayError('invalid', 'The pull request needs a title: the first line of --pr');
  if (parsePrUrl(message.title)) {
    throw new StripbayError(
      'invalid',
      '--pr takes the title and description of the pull request, stripbay done opens it',
    );
  }
  return message;
}

async function readFile(path: string): Promise<string> {
  if (path === '-') return Bun.stdin.text();
  const source = Bun.file(resolve(path));
  if (!(await source.exists())) throw new StripbayError('invalid', `Cannot read --pr-file ${path}`);
  return source.text();
}

// A pull request must carry all the work: nothing is pushed while some of it is in no commit.
function refuseUncommitted(root: string, paths: string[]): void {
  if (!paths.length) return;
  const named = paths.slice(0, PATHS_NAMED).join(', ');
  const more = paths.length > PATHS_NAMED ? ` and ${paths.length - PATHS_NAMED} more` : '';
  throw new StripbayError(
    'invalid',
    `Uncommitted changes in ${root}: ${named}${more}. Commit them, or remove what is not part of the work, ` +
      'then stripbay done again',
  );
}

const COMMANDS: Record<Forge, string> = { github: 'gh', gitlab: 'glab' };

// Nothing is pushed yet: once the owner set gh or glab up, the same command delivers the work.
function refuseNotReady({ forge }: RepoRef, branch: string): (error: unknown) => never {
  return (error) => {
    if (!(error instanceof HostNotReady)) throw error;
    throw new StripbayError(
      'failed',
      `${error.message}: ${branch} cannot get its pull request on ${FORGE_NAMES[forge]}. Nothing was pushed, the ` +
        `ticket stays yours. Only the owner can set ${COMMANDS[forge]} up: ask with stripbay blocked, and run ` +
        'stripbay done again once it is',
    );
  };
}

function missingMessage(branch: string): string {
  return (
    `The branch ${branch} has no pull request yet: give its title and description with ` +
    '--pr "<title>\\n\\n<description>" or --pr-file <path>, written like a commit message, in English. ' +
    'Stripbay squash-merges under that title'
  );
}

function numberOf(url: string): number | string {
  return parsePrUrl(url)?.number ?? '?';
}
