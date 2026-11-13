import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentSetup } from './types';
import { isRecord } from './validate';

// Transcripts grow to tens of MB: only their end is read, a window doubled until it holds a turn.
const FIRST_WINDOW = 64 * 1024;
const MAX_WINDOW = 4 * 1024 * 1024;

// The model and effort a Claude Code session runs with, from the last turn of its transcript: each answer of
// the model records both, so a switch with /model or /effort shows from the next answer. The format is
// internal to Claude Code, like the session files: best-effort, null when unreadable or not found.
export function readAgentSetup(projectsDir: string, sessionId: string, cwd: string): AgentSetup | null {
  try {
    const fd = openSync(transcriptPath(projectsDir, sessionId, cwd), 'r');
    try {
      return lastSetup(fd, fstatSync(fd).size);
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

// Claude Code files a transcript under the folder the session runs in, every character but letters and
// digits turned into a dash.
export function transcriptPath(projectsDir: string, sessionId: string, cwd: string): string {
  return join(projectsDir, cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`);
}

function lastSetup(fd: number, size: number): AgentSetup | null {
  for (let window = FIRST_WINDOW; ; window *= 2) {
    const start = Math.max(0, size - window);
    for (const line of completeLines(fd, start, size).reverse()) {
      const setup = turnSetup(line);
      if (setup) return setup;
    }
    if (start === 0 || window >= MAX_WINDOW) return null;
  }
}

// The lines of the file from `start` to its end, without the first one when the window cuts it.
function completeLines(fd: number, start: number, end: number): string[] {
  const buffer = Buffer.alloc(end - start);
  readSync(fd, buffer, 0, buffer.length, start);
  const lines = buffer.toString('utf8').split('\n');
  return start === 0 ? lines : lines.slice(1);
}

// An answer of the main conversation, not a subagent's nor one Claude Code wrote itself (`<synthetic>`).
function turnSetup(line: string): AgentSetup | null {
  if (!line.includes('"type":"assistant"')) return null;
  try {
    const entry: unknown = JSON.parse(line);
    if (!isRecord(entry) || entry.type !== 'assistant' || entry.isSidechain === true) return null;
    const model = isRecord(entry.message) ? entry.message.model : null;
    if (typeof model !== 'string' || !model || model.startsWith('<')) return null;
    return { model, effort: typeof entry.effort === 'string' && entry.effort ? entry.effort : null };
  } catch {
    return null;
  }
}
