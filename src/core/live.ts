import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readAgentSetup } from './agent-setup';
import { claudeProjectsDir, claudeSessionsDir } from './config';
import type { LiveSession } from './types';
import { isRecord } from './validate';

export type RunningSession = Omit<LiveSession, 'ticketIds'>;

// Running Claude Code sessions by session id.
export type LiveMap = Map<string, RunningSession>;

// A session file, with the start time of its process as Claude Code recorded it (`ps -o lstart` in UTC).
interface SessionFile {
  session: Omit<RunningSession, 'setup'>;
  procStart: string | null;
}

// Reads Claude Code's live session files (`<pid>.json`), and the model and effort of each running
// session from its transcript. The format is internal to Claude Code, so this is best-effort: anything
// unreadable or unexpected is skipped, never an error. A file left by a session that died, whose pid now
// belongs to another process, is told apart by the process start time.
export function readLiveSessions(
  dir: string = claudeSessionsDir(),
  projectsDir: string = claudeProjectsDir(),
): LiveMap {
  const files = listSessionFiles(dir).flatMap((path) => readSessionFile(path) ?? []);
  const starts = processStarts(files.flatMap((file) => (file.procStart ? [file.session.pid] : [])));
  const running = new Map<string, SessionFile['session']>();
  for (const { session, procStart } of files) {
    if (!isAlive(session.pid) || !sameProcess(procStart, starts.get(session.pid))) continue;
    const known = running.get(session.sessionId);
    if (!known || known.updatedAt < session.updatedAt) running.set(session.sessionId, session);
  }
  return new Map(
    [...running].map(([id, session]) => [id, { ...session, setup: readAgentSetup(projectsDir, id, session.cwd) }]),
  );
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

function listSessionFiles(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => join(dir, name));
  } catch {
    return [];
  }
}

function readSessionFile(path: string): SessionFile | null {
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!isRecord(data) || typeof data.pid !== 'number' || typeof data.sessionId !== 'string') return null;
    const session = {
      sessionId: data.sessionId,
      pid: data.pid,
      cwd: typeof data.cwd === 'string' ? data.cwd : '',
      name: typeof data.name === 'string' && data.name ? data.name : null,
      status: typeof data.status === 'string' ? data.status : 'unknown',
      jobId: typeof data.jobId === 'string' && data.jobId ? data.jobId : null,
      updatedAt: new Date(typeof data.updatedAt === 'number' ? data.updatedAt : 0).toISOString(),
    };
    return { session, procStart: typeof data.procStart === 'string' ? squash(data.procStart) : null };
  } catch {
    return null;
  }
}

// Without a recorded start, or without ps, only the pid can be checked.
function sameProcess(recorded: string | null, actual: string | undefined): boolean {
  return recorded === null || actual === undefined || recorded === actual;
}

// Start times of the given processes, in the format Claude Code records. One ps call for all of them.
function processStarts(pids: number[]): Map<number, string> {
  const starts = new Map<number, string>();
  if (!pids.length) return starts;
  try {
    const result = Bun.spawnSync(['ps', '-o', 'pid=,lstart=', '-p', pids.join(',')], {
      env: { ...process.env, TZ: 'UTC' },
      stdout: 'pipe',
      stderr: 'ignore',
    });
    for (const line of result.stdout.toString().split('\n')) {
      const match = /^\s*(\d+)\s+(.+)$/.exec(line);
      if (match?.[1] && match[2]) starts.set(Number(match[1]), squash(match[2]));
    }
  } catch {
    // no ps: fall back to the pid check
  }
  return starts;
}

function squash(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}
