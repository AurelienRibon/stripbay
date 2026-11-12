import { readLiveSessions, type LiveMap } from './live';

// Who performs a write. Agents are Claude Code sessions, identified by CLAUDE_CODE_SESSION_ID.
export type Caller = UserCaller | AgentCaller | DocketCaller;

export interface UserCaller {
  author: 'user';
}

export interface AgentCaller {
  author: 'agent';
  sessionId: string;
  cwd: string;
  branch: string | null; // current git branch of cwd
  name: string | null; // session name shown by Claude Code
}

// Docket itself, for what the server does on its own schedule.
export interface DocketCaller {
  author: 'docket';
}

export const USER: UserCaller = { author: 'user' };
export const DOCKET: DocketCaller = { author: 'docket' };

export function readCaller(live: LiveMap = readLiveSessions(), cwd: string = process.cwd()): Caller {
  const sessionId = process.env.CLAUDE_CODE_SESSION_ID;
  if (!sessionId) return USER;
  return { author: 'agent', sessionId, cwd, branch: gitBranch(cwd), name: live.get(sessionId)?.name ?? null };
}

export function callerSessionId(caller: Caller): string | null {
  return caller.author === 'agent' ? caller.sessionId : null;
}

function gitBranch(cwd: string): string | null {
  try {
    const result = Bun.spawnSync(['git', 'branch', '--show-current'], { cwd, stdout: 'pipe', stderr: 'ignore' });
    const branch = result.success ? result.stdout.toString().trim() : '';
    return branch || null;
  } catch {
    return null;
  }
}
