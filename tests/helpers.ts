import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agentClaim } from '../src/cli/claim';
import type { Listener } from '../src/cli/listen';
import { monitorParts } from '../src/cli/monitor-output';
import { createApp } from '../src/core/apps';
import type { AgentCaller } from '../src/core/context';
import { openStore, type Store } from '../src/core/db';
import { StripbayError } from '../src/core/errors';
import type { FolderTrust } from '../src/core/app-setup';
import type { AgentLauncher, LaunchRequest, ResumeRequest } from '../src/core/launch';
import { isAlive, readLiveSessions, type LiveMap, type RunningSession } from '../src/core/live';
import type { NewRepository } from '../src/core/new-repository';
import type { PrHost } from '../src/core/pr-sync';
import type { PrSnapshot } from '../src/core/prs';
import { LOGIN_ITEM_KEY } from '../src/desktop/app';
import { plistXml } from '../src/service/plist';

const CLI = join(import.meta.dir, '../src/cli/main.ts');

export const NO_LIVE: LiveMap = new Map();

// The folders of a run go in one folder of its own, removed once the run is over (tests/setup.ts):
// Bun reads the folders above the one it starts in, and a system temp folder filled with test folders would slow
// down every process a test starts.
const RUN_DIR = mkdtempSync(join(tmpdir(), `stripbay-tests-${process.pid}-`));

// Bun tells a test run nothing when it ends. A process of its own finds out, however the run ends: its input closes.
export function removeRunOnceOver(): void {
  const command = ['sh', '-c', 'trap "" INT TERM HUP; cat > /dev/null; rm -rf "$1"', 'sh', RUN_DIR];
  Bun.spawn(command, { stdin: 'pipe', stdout: 'ignore', stderr: 'ignore' }).unref();
}

// What a run left when that process was killed with it.
export function removeFinishedRuns(): void {
  for (const name of readdirSync(tmpdir())) {
    const pid = Number(/^stripbay-tests-(\d+)-/.exec(name)?.[1]);
    if (pid && !isAlive(pid)) rmSync(join(tmpdir(), name), { recursive: true, force: true });
  }
}

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function tempDir(): string {
  return mkdtempSync(join(RUN_DIR, 'test-'));
}

// A fresh store with one app, "storm" (prefix STORM), whose tickets may be tagged ui or charts.
export function testStore(): Store {
  const store = openStore(tempDir());
  createApp(store, { key: 'storm', name: 'STORM', prefix: 'STORM', tags: ['ui', 'charts'] });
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
        context: null,
        apiError: null,
        startedAt: new Date(0).toISOString(),
        updatedAt: new Date().toISOString(),
        ...session,
      };
      return [full.sessionId, full];
    }),
  );
}

// An agent's `stripbay claim`, run in this process on a connection of its own, as a claim process has one, at a
// quick pace: what it prints, as its monitor reads it. It listens `timeoutMs` at most, its whole life when null.
// Like runCli, it finds the running sessions in the home.
export async function claimHere(
  home: string,
  ids: string[],
  { sessionId = 's1', timeoutMs = 0 }: { sessionId?: string; timeoutMs?: number | null } = {},
): Promise<string> {
  const store = openStore(home);
  let printed = '';
  const say = async (text: string) => {
    printed += monitorParts(text)
      .map((part) => `${part}\n`)
      .join('');
  };
  const liveSessions = () => readLiveSessions(join(home, 'sessions'), join(home, 'projects'));
  const options = { force: false, json: false, timeoutMs };
  try {
    const listener = { ...QUICK_LISTENER, say, liveSessions };
    const lastWords = await agentClaim(store, ids, agent(sessionId), liveSessions(), options, listener);
    return lastWords ? `${printed}${lastWords}\n` : printed;
  } finally {
    store.db.close();
  }
}

// Waits until the condition holds, a few milliseconds at a time: for what a claim or a server does meanwhile.
export async function until(reached: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!reached()) {
    if (Date.now() > deadline) throw new Error('not reached in time');
    await Bun.sleep(5);
  }
}

// A claim that looks for changes every few milliseconds, settles a comment in a blink and lives seconds, not
// half an hour. No server brings the owner's words: the claim tells them.
export const QUICK_LISTENER: Omit<Listener, 'say' | 'liveSessions'> = {
  pollMs: 5,
  settleMs: 50,
  holdMs: 5,
  lifeMs: 20_000,
  bring: async () => false,
};

// GitHub for tests: the pull requests it knows by URL, edited by the test as GitHub would change them.
export interface FakePrHost extends PrHost {
  prs: Map<string, PrSnapshot>;
  merges: string[]; // URLs merged, in order
  mergeError: string | null; // when set, every merge is refused with it
  closes: string[]; // URLs closed, in order
  closeError: string | null; // when set, every close is refused with it
  logs: Map<string, string>; // the end of the log of the failed checks that have one, by check name
  replies: [threadId: string, body: string][]; // what was answered in review threads, in order
  resolved: string[]; // ids of the review threads resolved, in order
  set(url: string, patch: Partial<PrSnapshot>): void;
}

export const OPEN_PR: PrSnapshot = {
  title: 'A pull request',
  state: 'open',
  checks: 'passing',
  review: 'none',
  mergeable: 'mergeable',
  head: 'abc123',
  headBranch: 'fix/chart',
  mergeCommit: null,
  failedChecks: [],
  feedback: [],
  threads: [],
};

// The commit the fake host's merges make.
export const MERGE_COMMIT = '9d1e5b7c4a3f2e8d6b0a1c9e7f5d3b2a4c6e8f01';

// What the brief of a pull request adds to its snapshot.
const BRIEF = { author: 'octocat', createdAt: '2026-01-01T10:00:00.000Z', closedAt: null, additions: 12, deletions: 3 };

export function fakePrHost(): FakePrHost {
  const prs = new Map<string, PrSnapshot>();
  const host: FakePrHost = {
    prs,
    merges: [],
    mergeError: null,
    closes: [],
    closeError: null,
    logs: new Map(),
    replies: [],
    resolved: [],
    set(url, patch) {
      prs.set(url, { ...OPEN_PR, ...prs.get(url), ...patch });
    },
    async find(repo, branch) {
      const open = [...prs].find(
        ([url, pr]) => url.includes(repo.repo) && pr.headBranch === branch && pr.state === 'open',
      );
      return open?.[0] ?? null;
    },
    async open(repo, branch, message) {
      const url = `https://${repo.host}/${repo.repo}/pull/${prs.size + 1}`;
      host.set(url, { title: message.title, headBranch: branch });
      return url;
    },
    async edit(pr, message) {
      host.set(pr.url, { title: message.title });
    },
    async view(pr) {
      const snapshot = prs.get(pr.url);
      if (!snapshot) throw new Error(`no pull requests found for ${pr.url}\nsecond line`);
      return snapshot;
    },
    async brief(pr) {
      const { title, state, checks, review, mergeable } = await host.view(pr);
      return { ...BRIEF, url: pr.url, repo: pr.repo, number: pr.number, title, state, checks, review, mergeable };
    },
    async merge(pr, read) {
      if (host.mergeError) throw new Error(host.mergeError);
      if (prs.get(pr.url)?.head !== read.head) throw new Error('Head branch was modified');
      host.set(pr.url, { state: 'merged', mergeCommit: MERGE_COMMIT });
      host.merges.push(pr.url);
    },
    async close(pr) {
      if (host.closeError) throw new Error(host.closeError);
      host.set(pr.url, { state: 'closed' });
      host.closes.push(pr.url);
    },
    async failedLog(_pr, check) {
      return host.logs.get(check.name) ?? null;
    },
    async reply(_pr, threadId, body) {
      host.replies.push([threadId, body]);
    },
    async resolve(_pr, threadId) {
      host.resolved.push(threadId);
    },
  };
  return host;
}

// Claude Code for tests: starts nothing, remembers what it was asked and names the sessions s1, s2... A resumed
// session gets the job id job-<session id>.
export interface FakeLauncher extends AgentLauncher {
  requests: LaunchRequest[];
  stopped: string[]; // job ids, in order
  resumed: ResumeRequest[];
  removed: string[]; // session ids, in order
  error: string | null; // when set, every launch, stop, resume and removal fails with it
  inRepository: boolean; // whether the folders are in a git repository: a session then gets a worktree
  newRepository: NewRepository | null; // what Stripbay makes of the folder before a launch
  folderTrust: FolderTrust | null; // what Claude Code says of every folder
}

export function fakeLauncher(): FakeLauncher {
  const launcher: FakeLauncher = {
    requests: [],
    stopped: [],
    resumed: [],
    removed: [],
    error: null,
    inRepository: true,
    newRepository: null,
    folderTrust: 'trusted',
    async repository() {
      return launcher.newRepository;
    },
    async trust() {
      return launcher.folderTrust;
    },
    async worktree(folder, _id, name) {
      return launcher.inRepository ? { cwd: join(folder, 'worktrees', name), branch: name } : null;
    },
    async launch(request) {
      if (launcher.error) throw new StripbayError('failed', launcher.error);
      launcher.requests.push(request);
      return `s${launcher.requests.length}`;
    },
    async stop(jobId) {
      if (launcher.error) throw new StripbayError('failed', launcher.error);
      launcher.stopped.push(jobId);
    },
    async resume(request) {
      if (launcher.error) throw new StripbayError('failed', launcher.error);
      launcher.resumed.push(request);
      return `job-${request.sessionId}`;
    },
    async remove(sessionId) {
      if (launcher.error) throw new StripbayError('failed', launcher.error);
      launcher.removed.push(sessionId);
    },
  };
  return launcher;
}

// The GitHub CLI for tests: a script that logs its arguments and its working directory, prints the given
// output and exits with the code. Point STRIPBAY_GH at `binary`.
export interface FakeGh {
  binary: string;
  calls(): string[]; // the arguments of each call, in order
  cwd(): string; // where it last ran
}

export function fakeGh(output: object | string, code = 0): FakeGh {
  const dir = tempDir();
  writeFileSync(join(dir, 'output'), typeof output === 'string' ? output : JSON.stringify(output));
  writeFileSync(join(dir, 'code'), `${code}\n`);
  linkScript(join(dir, 'gh'), GH);
  const logged = (name: string) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
  return {
    binary: join(dir, 'gh'),
    calls: () => logged('args').split('\x1e').filter(Boolean),
    cwd: () => logged('cwd').trim(),
  };
}

const GH = `#!/bin/sh
dir="\${0%/*}"
printf '%s\\036' "$*" >> "$dir/args"
pwd -P > "$dir/cwd"
read -r code < "$dir/code"
if [ "$code" = 0 ]; then cat "$dir/output"; else cat "$dir/output" >&2; fi
exit "$code"
`;

// Makes `path` run the shell script, which finds the folder it is called from in "${0%/*}". Each script is
// one file, linked from every path: macOS checks a new executable before its first run, which takes longer
// than the run itself.
// The Stripbay.app of a home other than the owner's, inside it, whose executable runs `script`. Unless it `answers`, it
// is built from sources that cannot tell whether it opens at login.
export function fakeStripbayApp(home: string, script: string, answers = true): void {
  const contents = join(home, 'Stripbay.app', 'Contents');
  mkdirSync(join(contents, 'MacOS'), { recursive: true });
  writeFileSync(join(contents, 'Info.plist'), plistXml(answers ? { [LOGIN_ITEM_KEY]: true } : {}));
  writeFileSync(join(contents, 'MacOS', 'Stripbay'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
}

export function linkScript(path: string, script: string): void {
  let file = SCRIPTS.get(script);
  if (!file) {
    file = join(tempDir(), 'script');
    writeFileSync(file, script);
    chmodSync(file, 0o755);
    SCRIPTS.set(script, file);
  }
  symlinkSync(file, path);
}

const SCRIPTS = new Map<string, string>();

// Runs the CLI in a child process against the given data dir, as the user unless a session id is given.
export async function runCli(
  home: string,
  args: string[],
  options: { sessionId?: string; cwd?: string; stdin?: string; env?: Record<string, string> } = {},
): Promise<CliResult> {
  const env: Record<string, string | undefined> = {
    ...process.env,
    STRIPBAY_HOME: home,
    CLAUDE_CONFIG_DIR: home,
    ...options.env,
  };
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
