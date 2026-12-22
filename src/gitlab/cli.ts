import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { RepoRef } from '../core/pr-sync';
import { HostNotReady } from '../core/pr-sync';

// The GitLab CLI, which carries the owner's login to each GitLab he works with, gitlab.com or his own.
// Binary: $STRIPBAY_GLAB, else `glab` in PATH, else where Homebrew puts it (a LaunchAgent has a bare PATH).

const HOMEBREW_PATHS = ['/opt/homebrew/bin/glab', '/usr/local/bin/glab'];
const TIMEOUT_MS = 30_000;

// The GitLab CLI Stripbay runs, null when none is installed.
export function glabBinary(): string | null {
  return process.env.STRIPBAY_GLAB || Bun.which('glab') || HOMEBREW_PATHS.find((path) => existsSync(path)) || null;
}

// Whether the owner logged glab in to the host: how Stripbay knows a GitLab, whatever its name. Read in the
// configuration of glab, without the network: a login that expired still counts, offline too. The token itself is
// not kept.
export async function glabKnows(host: string): Promise<boolean> {
  const binary = glabBinary();
  if (!binary || !existsSync(binary)) {
    return false;
  }
  const { code, stdout } = await runGlab(binary, ['config', 'get', 'token', '--host', host], WITHOUT_TOKENS);
  return code === 0 && stdout.trim() !== '';
}

// What a call to the REST API of the project answers. `path` goes after projects/<project>, `fields` are its body.
export async function projectApi(
  project: RepoRef,
  path: string,
  method: 'GET' | 'POST' | 'PUT' = 'GET',
  fields: Record<string, string> = {},
): Promise<string> {
  return api(project.host, [`projects/${encodeURIComponent(project.repo)}${path}`, '--method', method], fields);
}

// What the GraphQL API of the host answers, parsed.
export async function graphql(host: string, query: string, variables: Record<string, string>): Promise<unknown> {
  return JSON.parse(await api(host, ['graphql'], { ...variables, query }));
}

// ------------------------------------------------------------------------------
// MARK: HELPERS
// ------------------------------------------------------------------------------

const NOT_INSTALLED = 'The GitLab CLI (glab) is not installed (brew install glab, then glab auth login)';
const LOGGED_OUT = /Unauthenticated|Invalid token|\(HTTP 401\)/; // no login, then an expired one in GraphQL and in REST

// glab answers for every host with the token of these, when they are set.
const WITHOUT_TOKENS = { GITLAB_TOKEN: undefined, GITLAB_ACCESS_TOKEN: undefined, OAUTH_TOKEN: undefined };

interface Ran {
  code: number;
  stdout: string;
  stderr: string;
}

// Rejects with what GitLab says, or HostNotReady.
async function api(host: string, args: string[], fields: Record<string, string>): Promise<string> {
  const binary = glabBinary();
  if (!binary || !existsSync(binary)) {
    throw new HostNotReady(NOT_INSTALLED);
  }
  const body = Object.entries(fields).flatMap(([name, value]) => ['--raw-field', `${name}=${value}`]);
  const { code, stdout, stderr } = await runGlab(binary, ['api', '--hostname', host, ...args, ...body]);
  if (code === 0) {
    return stdout;
  }
  if (LOGGED_OUT.test(stderr)) {
    throw new HostNotReady(`The GitLab CLI (glab) is not logged in to ${host} (glab auth login --hostname ${host})`);
  }
  throw new Error(reasonOf(stderr) || `glab api failed with code ${code}`);
}

// "glab: 404 Not found (HTTP 404)", or a box drawn around the reason: its words are on the last line.
function reasonOf(stderr: string): string {
  const lines = stderr.split('\n').map((line) => line.trim());
  return (lines.findLast(Boolean) ?? '').replace(/^glab: /, '');
}

// Runs outside any repository, so glab never touches a local checkout, and never asks nor advertises anything.
async function runGlab(binary: string, args: string[], env: Record<string, undefined> = {}): Promise<Ran> {
  const child = Bun.spawn([binary, ...args], {
    cwd: tmpdir(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: TIMEOUT_MS,
    env: { ...process.env, NO_PROMPT: '1', NO_COLOR: '1', GLAB_CHECK_UPDATE: 'false', ...env },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout, stderr };
}
