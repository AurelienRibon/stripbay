import type { RepoRef } from '../core/pr-sync';
import { glabKnows } from '../gitlab/cli';
import { run } from '../update/run';

// Where the work of a branch goes. With origin on GitHub, or on a GitLab the owner logged glab in to, a pull request
// against its default branch. Anywhere else (no origin, another host, a folder), Stripbay talks to no host: the work
// goes straight into the default branch of the repository on this machine.

export interface RemoteRepo {
  host: string; // github.com
  repo: string; // <owner>/<repo>, <group>/<subgroup>/<project> on GitLab
}

export interface Target {
  remote: RepoRef | null; // origin, where pull requests open. Null: the work is merged here
  base: string; // what a branch of work is cut from and compared to: origin/main, or main
  branch: string; // the name of the default branch: main
}

export async function readTarget(root: string): Promise<Target | null> {
  const remote = await pullRequestOrigin(root);
  const originHead = await defaultOfOrigin(root);
  if (remote) return originHead ? { remote, base: originHead, branch: withoutOrigin(originHead) } : null;
  const branch = await localDefault(root, originHead);
  return branch ? { remote: null, base: branch, branch } : null;
}

// origin when Stripbay opens pull requests there, null for a folder in no repository too. The name of a GitLab
// tells nothing (git.acme.com): one is a host glab is logged in to. Without glab, its work is merged here.
export async function pullRequestOrigin(folder: string): Promise<RepoRef | null> {
  const remote = parseRemoteUrl(await git(folder, 'config', '--get', 'remote.origin.url').catch(() => ''));
  if (!remote) return null;
  if (isGitHubHost(remote.host)) return { forge: 'github', ...remote };
  return (await glabKnows(remote.host)) ? { forge: 'gitlab', ...remote } : null;
}

// Reads https://github.com/acme/storm.git, git@github.com:acme/storm.git, ssh://git@github.com/acme/storm, and the
// same in the subgroups of a GitLab, whose host may have no dot (http://gitlab/acme/storm). The port of a web address
// is part of its host, that of ssh is not.
// Null for a path or anything else that names no <owner>/<repo> on a host.
export function parseRemoteUrl(url: string): RemoteRepo | null {
  const match =
    /^(?:(https?|ssh):\/\/)?(?:[^@/\s]+@)?([^/:\s]+)(:\d+(?=\/))?[/:]([^/\s]+(?:\/[^/\s]+)*\/[^/\s]+?)(?:\.git)?\/?$/.exec(
      url.trim(),
    );
  if (!match?.[2] || !match[4]) return null;
  const port = match[1]?.startsWith('http') ? (match[3] ?? '') : '';
  return { host: `${match[2]}${port}`.toLowerCase(), repo: match[4].toLowerCase() };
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
