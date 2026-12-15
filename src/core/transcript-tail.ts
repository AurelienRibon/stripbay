import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The end of a Claude Code transcript, where what a session does now is told. Transcripts grow to tens of MB:
// only their end is read, a window doubled until it holds what is looked for.
const FIRST_WINDOW = 64 * 1024;
const MAX_WINDOW = 4 * 1024 * 1024;

// Claude Code files a transcript under the folder the session started in, every character but letters and
// digits turned into a dash. Resumed in another one (Stripbay resumes from the main checkout a session that started
// in a worktree), it goes on writing there: when the folder of `cwd` has none, all of them are looked in.
export function transcriptPath(projectsDir: string, sessionId: string, cwd: string): string {
  const path = join(transcriptsFolder(projectsDir, cwd), `${sessionId}.jsonl`);
  return existsSync(path) ? path : (findTranscript(projectsDir, sessionId) ?? path);
}

export function transcriptsFolder(projectsDir: string, cwd: string): string {
  return join(projectsDir, cwd.replace(/[^a-zA-Z0-9]/g, '-'));
}

// The transcript of the session in whichever folder it is, the last written when several hold one. Null when none
// does.
export function findTranscript(projectsDir: string, sessionId: string): string | null {
  if (!/^[\w-]+$/.test(sessionId)) return null;
  const paths = listFolders(projectsDir)
    .map((folder) => join(projectsDir, folder, `${sessionId}.jsonl`))
    .filter((path) => existsSync(path));
  return paths.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null;
}

// What `pick` makes of the last line it picks one from, going up from the end of the transcript. Null when it
// picks none, or the transcript cannot be read.
export function findFromEnd<T>(path: string, pick: (line: string) => T | null): T | null {
  return readFromEnd(path, (lines) => lastPicked(lines, pick));
}

// What `read` makes of the last lines of the transcript, in their order: the window grows until `read` returns
// something. `last` says it is the last window, holding the whole transcript or as much as is ever read. Null
// when `read` returns nothing, or the transcript cannot be read.
export function readFromEnd<T>(path: string, read: (lines: string[], last: boolean) => T | null): T | null {
  try {
    const fd = openSync(path, 'r');
    try {
      return readInTail(fd, fstatSync(fd).size, read);
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

function readInTail<T>(fd: number, size: number, read: (lines: string[], last: boolean) => T | null): T | null {
  for (let window = FIRST_WINDOW; ; window *= 2) {
    const start = Math.max(0, size - window);
    const last = start === 0 || window >= MAX_WINDOW;
    const found = read(completeLines(fd, start, size), last);
    if (found !== null || last) return found;
  }
}

function lastPicked<T>(lines: string[], pick: (line: string) => T | null): T | null {
  for (const line of lines.reverse()) {
    const found = pick(line);
    if (found !== null) return found;
  }
  return null;
}

// The lines of the file from `start` to its end, without the first one when the window cuts it.
function completeLines(fd: number, start: number, end: number): string[] {
  const buffer = Buffer.alloc(end - start);
  readSync(fd, buffer, 0, buffer.length, start);
  const lines = buffer.toString('utf8').split('\n');
  return start === 0 ? lines : lines.slice(1);
}

function listFolders(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
