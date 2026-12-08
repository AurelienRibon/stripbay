import { basename, dirname, resolve } from 'node:path';
import { readLiveSessions, type LiveMap } from './live';

// Who performs a write. Agents are Claude Code sessions, identified by CLAUDE_CODE_SESSION_ID.
export type Caller = UserCaller | AgentCaller | StripbayCaller;

export interface UserCaller {
  author: 'user';
}

export interface AgentCaller {
  author: 'agent';
  sessionId: string;
  cwd: string; // where the session resumes from: the main checkout's folder when it works in a linked worktree
  branch: string | null; // current git branch of the folder it works in
  name: string | null; // session name shown by Claude Code
}

// Stripbay itself, for what the server does on its own schedule.
export interface StripbayCaller {
  author: 'stripbay';
}

export const USER: UserCaller = { author: 'user' };
export const STRIPBAY: StripbayCaller = { author: 'stripbay' };

// Set in the session of the chat (chat.ts): its agent acts for the owner, who asks it from the web UI. What it
// writes is his, and no ticket takes that session for one of its agents.
export const FOR_OWNER = 'STRIPBAY_FOR_OWNER';

export function readCaller(live: LiveMap = readLiveSessions(), cwd: string = process.cwd()): Caller {
  const sessionId = process.env.CLAUDE_CODE_SESSION_ID;
  if (!sessionId || process.env[FOR_OWNER]) return USER;
  const name = live.get(sessionId)?.name ?? null;
  return { author: 'agent', sessionId, cwd: mainCheckoutFolder(cwd), branch: gitBranch(cwd), name };
}

// Whether this process runs in the session of the chat, acting for the owner.
export function actsForOwner(): boolean {
  return Boolean(process.env.CLAUDE_CODE_SESSION_ID && process.env[FOR_OWNER]);
}

export function callerSessionId(caller: Caller): string | null {
  return caller.author === 'agent' ? caller.sessionId : null;
}

function gitBranch(cwd: string): string | null {
  return git(cwd, 'branch', '--show-current')?.trim() || null;
}

// The same folder in the repository's main checkout, when cwd is in a linked worktree: the sessions of a
// project then resume from one place, even once their worktree is gone. Outside a repository, cwd itself.
function mainCheckoutFolder(cwd: string): string {
  const output = git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir', '--show-prefix');
  const [commonDir, prefix = ''] = output?.split('\n') ?? [];
  if (!commonDir || basename(commonDir) !== '.git') return cwd;
  return resolve(dirname(commonDir), prefix);
}

// Stdout of a git command, null when it fails or git is missing.
function git(cwd: string, ...args: string[]): string | null {
  try {
    const result = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'ignore' });
    return result.success ? result.stdout.toString() : null;
  } catch {
    return null;
  }
}
