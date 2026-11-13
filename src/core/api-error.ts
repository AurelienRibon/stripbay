import { findFromEnd, transcriptPath } from './transcript-tail';
import type { ApiError } from './types';
import { isRecord } from './validate';

const MESSAGE_MAX = 200;

// The API error the last turn of a session ended on, null when its last answer is one of the model. Claude
// Code writes such an error in the transcript as an answer of its own, flagged: the turn is over, and the
// session does nothing until it is told to go on. A command the owner runs in it (/login) is no answer: only
// the next one of the model clears the error. Best-effort like the rest of the transcript, null when unreadable.
export function readApiError(projectsDir: string, sessionId: string, cwd: string): ApiError | null {
  return findFromEnd(transcriptPath(projectsDir, sessionId, cwd), answerError)?.error ?? null;
}

// Null for a line that is no answer of the main conversation: the search goes on above it.
function answerError(line: string): { error: ApiError | null } | null {
  if (!line.includes('"type":"assistant"')) return null;
  try {
    const entry: unknown = JSON.parse(line);
    if (!isRecord(entry) || entry.type !== 'assistant' || entry.isSidechain === true) return null;
    if (entry.isApiErrorMessage !== true) return { error: null };
    const at = typeof entry.timestamp === 'string' ? entry.timestamp : '';
    return { error: { message: errorMessage(entry.message), at } };
  } catch {
    return null;
  }
}

// As Claude Code showed it: "Please run /login · API Error: 403 ...".
function errorMessage(message: unknown): string {
  const blocks = isRecord(message) && Array.isArray(message.content) ? message.content : [];
  const text = blocks
    .flatMap((block) => (isRecord(block) && typeof block.text === 'string' ? [block.text] : []))
    .join(' ')
    .trim()
    .replace(/\s+/g, ' ');
  if (!text) return 'API error';
  return text.length > MESSAGE_MAX ? `${text.slice(0, MESSAGE_MAX)}…` : text;
}
