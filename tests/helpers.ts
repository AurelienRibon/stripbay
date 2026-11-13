import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/core/apps';
import type { AgentCaller } from '../src/core/context';
import { openStore, type Store } from '../src/core/db';
import { DocketError } from '../src/core/errors';
import type { AgentLauncher, LaunchRequest, ResumeRequest } from '../src/core/launch';
import type { LiveMap, RunningSession } from '../src/core/live';
import type { PrHost } from '../src/core/pr-sync';
import type { PrSnapshot } from '../src/core/prs';

const CLI = join(import.meta.dir, '../src/cli/main.ts');

export const NO_LIVE: LiveMap = new Map();

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'docket-test-'));
}

// A fresh store with one app, "stoic" (prefix STOIC), whose tickets may be tagged ui or charts.
export function testStore(): Store {
  const store = openStore(tempDir());
  createApp(store, { key: 'stoic', name: 'STOIC', prefix: 'STOIC', tags: ['ui', 'charts'] });
  return store;
}

export function agent(sessionId: string, branch: string | null = null): AgentCaller {
  return { author: 'agent', sessionId, cwd: '/tmp', branch, name: null };
}

export function liveMap(...sessions: Partial<RunningSession>[]): LiveMap {
  return new Map(
    sessions.map((session) => {
      const full: RunningSession = {
        sessionId: 'unknown',
        pid: process.pid,
        cwd: '/tmp',
        name: null,
        status: 'busy',
        jobId: null,
        setup: null,
        apiError: null,
        updatedAt: new Date().toISOString(),
        ...session,
      };
      return [full.sessionId, full];
    }),
  );
}

// GitHub for tests: the pull requests it knows by URL, edited by the test as GitHub would change them.
export interface FakePrHost extends PrHost {
  prs: Map<string, PrSnapshot>;
  merges: string[]; // URLs merged, in order
  mergeError: string | null; // when set, every merge is refused with it
  closes: string[]; // URLs closed, in order
  closeError: string | null; // when set, every close is refused with it
  set(url: string, patch: Partial<PrSnapshot>): void;
}

export const OPEN_PR: PrSnapshot = {
  title: 'A pull request',
  state: 'open',
  checks: 'passing',
  review: 'none',
  mergeable: 'mergeable',
  head: 'abc123',
  failedChecks: [],
  feedback: [],
};

export function fakePrHost(): FakePrHost {
  const prs = new Map<string, PrSnapshot>();
  const host: FakePrHost = {
    prs,
    merges: [],
    mergeError: null,
    closes: [],
    closeError: null,
    set(url, patch) {
      prs.set(url, { ...OPEN_PR, ...prs.get(url), ...patch });
    },
    async view(pr) {
      const snapshot = prs.get(pr.url);
      if (!snapshot) throw new Error(`no pull requests found for ${pr.url}\nsecond line`);
      return snapshot;
    },
    async merge(pr, read) {
      if (host.mergeError) throw new Error(host.mergeError);
      if (prs.get(pr.url)?.head !== read.head) throw new Error('Head branch was modified');
      host.set(pr.url, { state: 'merged' });
      host.merges.push(pr.url);
    },
    async close(pr) {
      if (host.closeError) throw new Error(host.closeError);
      host.set(pr.url, { state: 'closed' });
      host.closes.push(pr.url);
    },
  };
  return host;
}

// Claude Code for tests: starts nothing, remembers what it was asked and names the sessions s1, s2...
export interface FakeLauncher extends AgentLauncher {
  requests: LaunchRequest[];
  stopped: string[]; // job ids, in order
  resumed: ResumeRequest[];
  removed: string[]; // session ids, in order
  error: string | null; // when set, every launch, stop, resume and removal fails with it
  repository: boolean; // whether the folders are in a git repository: a session then gets a worktree
}

export function fakeLauncher(): FakeLauncher {
  const launcher: FakeLauncher = {
    requests: [],
    stopped: [],
    resumed: [],
    removed: [],
    error: null,
    repository: true,
    async worktree(folder, _id, name) {
      return launcher.repository ? { cwd: join(folder, 'worktrees', name), branch: name } : null;
    },
    async launch(request) {
      if (launcher.error) throw new DocketError('failed', launcher.error);
      launcher.requests.push(request);
      return `s${launcher.requests.length}`;
    },
    async stop(jobId) {
      if (launcher.error) throw new DocketError('failed', launcher.error);
      launcher.stopped.push(jobId);
    },
    async resume(request) {
      if (launcher.error) throw new DocketError('failed', launcher.error);
      launcher.resumed.push(request);
    },
    async remove(sessionId) {
      if (launcher.error) throw new DocketError('failed', launcher.error);
      launcher.removed.push(sessionId);
    },
  };
  return launcher;
}

// Runs the CLI in a child process against the given data dir, as the user unless a session id is given.
export async function runCli(
  home: string,
  args: string[],
  options: { sessionId?: string; cwd?: string; stdin?: string } = {},
): Promise<CliResult> {
  const env: Record<string, string | undefined> = { ...process.env, DOCKET_HOME: home, CLAUDE_CONFIG_DIR: home };
  delete env.CLAUDE_CODE_SESSION_ID;
  if (options.sessionId) env.CLAUDE_CODE_SESSION_ID = options.sessionId;
  const child = Bun.spawn([process.execPath, '--no-env-file', CLI, ...args], {
    env,
    cwd: options.cwd ?? home,
    stdin: options.stdin === undefined ? 'ignore' : new Blob([options.stdin]),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout, stderr };
}
