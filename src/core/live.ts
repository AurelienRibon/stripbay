import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeSessionsDir } from './config';
import type { LiveSession } from './types';
import { isRecord } from './validate';

export type RunningSession = Omit<LiveSession, 'ticketIds'>;

// Running Claude Code sessions by session id.
export type LiveMap = Map<string, RunningSession>;

// Reads Claude Code's live session files (`<pid>.json`). The format is internal to Claude Code, so this is
// best-effort: anything unreadable or unexpected is skipped, never an error.
export function readLiveSessions(dir: string = claudeSessionsDir()): LiveMap {
  const live: LiveMap = new Map();
  for (const session of listSessionFiles(dir).map(readSessionFile)) {
    if (!session || !isAlive(session.pid)) continue;
    const known = live.get(session.sessionId);
    if (!known || known.updatedAt < session.updatedAt) live.set(session.sessionId, session);
  }
  return live;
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

function readSessionFile(path: string): RunningSession | null {
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (!isRecord(data) || typeof data.pid !== 'number' || typeof data.sessionId !== 'string') return null;
    return {
      sessionId: data.sessionId,
      pid: data.pid,
      cwd: typeof data.cwd === 'string' ? data.cwd : '',
      name: typeof data.name === 'string' && data.name ? data.name : null,
      status: typeof data.status === 'string' ? data.status : 'unknown',
      updatedAt: new Date(typeof data.updatedAt === 'number' ? data.updatedAt : 0).toISOString(),
    };
  } catch {
    return null;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}
