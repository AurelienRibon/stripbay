import { run } from '../update/run';

// Where the work of a branch goes. With origin on GitHub, a pull request against its default branch. Anywhere
// else (no origin, another host, a folder), Stripbay talks to no host: the work goes straight into the default
// branch of the repository on this machine.

export interface RemoteRepo {
  host: string; // github.com
  repo: string; // <owner>/<repo>
}

export interface Target {
  github: RemoteRepo | null; // origin, where pull requests open. Null: the work is merged here
  base: string; // what a branch of work is cut from and compared to: origin/main, or main
  branch: string; // the name of the default branch: main
}

export async function readTarget(root: string): Promise<Target | null> {
  const github = await githubOrigin(root);
  const originHead = await defaultOfOrigin(root);
  if (github) return originHead ? { github, base: originHead, branch: withoutOrigin(originHead) } : null;
  const branch = await localDefault(root, originHead);
  return branch ? { github: null, base: branch, branch } : null;
}

// origin when it is on GitHub, null for a folder in no repository too.
export async function githubOrigin(folder: string): Promise<RemoteRepo | null> {
  const remote = parseRemoteUrl(await git(folder, 'config', '--get', 'remote.origin.url').catch(() => ''));
  return remote && isGitHubHost(remote.host) ? remote : null;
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

// github.com, and the names GitHub Enterprise goes by: github.acme.com, acme.ghe.com.
export function isGitHubHost(host: string): boolean {
  return host === 'github.com' || host.startsWith('github.') || host.endsWith('.ghe.com');
}

// "origin/main": what origin says its default branch is, else the usual names.
async function defaultOfOrigin(root: string): Promise<string | null> {
  const head = await git(root, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD').catch(() => null);
  if (head) return head;
  for (const name of ['origin/main', 'origin/master']) {
    if (await hasRef(root, `refs/remotes/${name}`)) return name;
  }
  return null;
}

// The local branch named like the default branch of origin, when there is one, else the usual names.
async function localDefault(root: string, originHead: string | null): Promise<string | null> {
  const names = [...(originHead ? [withoutOrigin(originHead)] : []), 'main', 'master'];
  for (const name of names) {
    if (await hasRef(root, `refs/heads/${name}`)) return name;
  }
  return null;
}

function withoutOrigin(ref: string): string {
  return ref.replace(/^origin\//, '');
}

async function hasRef(root: string, ref: string): Promise<boolean> {
  return (await git(root, 'rev-parse', '--verify', '--quiet', ref).catch(() => null)) !== null;
}

async function git(dir: string, ...args: string[]): Promise<string> {
  return (await run(['git', ...args], dir)).trim();
}
