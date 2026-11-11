import { homedir } from 'node:os';
import { join } from 'node:path';

export const DEFAULT_PORT = 7878;

export function docketHome(): string {
  return process.env.DOCKET_HOME || join(homedir(), '.docket');
}

export function docketPort(): number {
  const port = Number(process.env.DOCKET_PORT);
  return Number.isInteger(port) && port > 0 ? port : DEFAULT_PORT;
}

// Where Claude Code keeps its live session files. CLAUDE_CONFIG_DIR is Claude Code's own override.
export function claudeSessionsDir(): string {
  return join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'sessions');
}
