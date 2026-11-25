import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readContextSize } from './agent-context';
import { readAgentSetup } from './agent-setup';
import { readApiError } from './api-error';
import { claudeProjectsDir, claudeSessionsDir } from './config';
import type { ApiError, LiveSession } from './types';
import { isRecord } from './validate';

export type RunningSession = Omit<LiveSession, 'ticketIds'>;

// What Claude Code reports for a session working on a turn.
export const BUSY = 'busy';
// And for one that sits there, its turn over, with a background command still running: its claim to begin with.
export const SHELL = 'shell';
// Sitting there, with nothing running or with a background command.
const SITTING: ReadonlySet<string> = new Set(['idle', SHELL]);

// Running Claude Code sessions by session id.
export type LiveMap = Map<string, RunningSession>;

// Whether the turn of the session is over, and it waits for nobody: a session that listens on its tickets sits there.
export function isSitting(session: Pick<RunningSession, 'status'>): boolean {
  return SITTING.has(session.status);
}

// What the session file tells of a session, the rest comes from its transcript.
type FiledSession = Omit<RunningSession, 'setup' | 'context' | 'apiError'>;

// A session file, with the start time of its process as Claude Code recorded it (`ps -o lstart` in UTC).
interface SessionFile {
  session: FiledSession;
  procStart: string | null;
}

// Reads Claude Code's live session files (`<pid>.json`), and from the transcript of each running session its
// model and effort, the size of its context, and the API error it stopped on if any. The format is internal to Claude Code, so this is best-effort: anything
// unreadable or unexpected is skipped, never an error. A file left by a session that died, whose pid now
// belongs to another process, is told apart by the process start time.
export function readLiveSessions(
  dir: string = claudeSessionsDir(),
  projectsDir: string = claudeProjectsDir(),
): LiveMap {
  const files = listSessionFiles(dir).flatMap((path) => readSessionFile(path) ?? []);
  const starts = processStarts(files.flatMap((file) => (file.procStart ? [file.session.pid] : [])));
  const running = new Map<string, FiledSession>();
  for (const { session, procStart } of files) {
    if (!isAlive(session.pid) || !sameProcess(procStart, starts.get(session.pid))) continue;
    const known = running.get(session.sessionId);
    if (!known || known.updatedAt < session.updatedAt) running.set(session.sessionId, session);
  }
  return new Map([...running].map(([id, session]) => [id, withTranscript(session, projectsDir)]));
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

function withTranscript(session: FiledSession, projectsDir: string): RunningSession {
  const { sessionId, cwd } = session;
  return {
    ...session,
    setup: readAgentSetup(projectsDir, sessionId, cwd),
    context: readContextSize(projectsDir, sessionId, cwd),
    apiError: stoppedOn(session, projectsDir),
  };
}

// A session working on a turn is past the error its last one ended on.
function stoppedOn(session: FiledSession, projectsDir: string): ApiError | null {
  return session.status === BUSY ? null : readApiError(projectsDir, session.sessionId, session.cwd);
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
      startedAt: new Date(typeof data.startedAt === 'number' ? data.startedAt : 0).toISOString(),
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
