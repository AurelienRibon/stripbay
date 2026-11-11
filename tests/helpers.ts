import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/core/apps';
import type { AgentCaller } from '../src/core/context';
import { openStore, type Store } from '../src/core/db';
import type { LiveMap, RunningSession } from '../src/core/live';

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

// A fresh store with one app, "stoic" (prefix STOIC).
export function testStore(): Store {
  const store = openStore(tempDir());
  createApp(store, { key: 'stoic', name: 'STOIC', prefix: 'STOIC' });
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
        updatedAt: new Date().toISOString(),
        ...session,
      };
      return [full.sessionId, full];
    }),
  );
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
