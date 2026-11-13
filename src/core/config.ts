import { existsSync, readFileSync } from 'node:fs';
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
  return join(claudeConfigDir(), 'sessions');
}

// Where Claude Code keeps the transcripts of its sessions, one folder per working directory.
export function claudeProjectsDir(): string {
  return join(claudeConfigDir(), 'projects');
}

// The key of the quick add rewrite, from ANTHROPIC_API_KEY or else from <home>/.env: exporting the
// variable in a shell would also switch Claude Code to that key.
export function anthropicApiKey(home: string): string | null {
  return process.env.ANTHROPIC_API_KEY || envFileValue(join(home, '.env'), 'ANTHROPIC_API_KEY');
}

// The value of `NAME=value` in a .env file, without its quotes. Null when the file or the line is missing.
export function envFileValue(path: string, name: string): string | null {
  if (!existsSync(path)) return null;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match?.[1] === name) return (match[2] ?? '').replace(/^(["'])(.*)\1$/, '$2') || null;
  }
  return null;
}

function claudeConfigDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
}
