import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';

// The end of a Claude Code transcript, where what a session does now is told. Transcripts grow to tens of MB:
// only their end is read, a window doubled until it holds what is looked for.
const FIRST_WINDOW = 64 * 1024;
const MAX_WINDOW = 4 * 1024 * 1024;

// Claude Code files a transcript under the folder the session runs in, every character but letters and
// digits turned into a dash.
export function transcriptPath(projectsDir: string, sessionId: string, cwd: string): string {
  return join(projectsDir, cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`);
}

// What `pick` makes of the last line it picks one from, going up from the end of the transcript. Null when it
// picks none, or the transcript cannot be read.
export function findFromEnd<T>(path: string, pick: (line: string) => T | null): T | null {
  try {
    const fd = openSync(path, 'r');
    try {
      return findInTail(fd, fstatSync(fd).size, pick);
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

function findInTail<T>(fd: number, size: number, pick: (line: string) => T | null): T | null {
  for (let window = FIRST_WINDOW; ; window *= 2) {
    const start = Math.max(0, size - window);
    for (const line of completeLines(fd, start, size).reverse()) {
      const found = pick(line);
      if (found !== null) return found;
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
