import { findFromEnd, transcriptPath } from './transcript-tail';
import { isRecord } from './validate';

// The tokens the API counts in the input of an answer, the cache included.
const INPUT_KEYS = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'];

// How many tokens the context of a Claude Code session holds, read from the end of its transcript, so it costs no
// API call: what its last answer was sent, the way Claude Code's status line counts it, or what a compaction that
// came after it left. Best-effort like the rest of the transcript, null when unreadable or not told.
export function readContextSize(projectsDir: string, sessionId: string, cwd: string): number | null {
  return findFromEnd(transcriptPath(projectsDir, sessionId, cwd), contextOf)?.tokens ?? null;
}

// Null for a line that tells nothing of the context: the search goes on above it.
function contextOf(line: string): { tokens: number | null } | null {
  if (!line.includes('"assistant"') && !line.includes('"compact_boundary"')) return null;
  try {
    const entry: unknown = JSON.parse(line);
    if (!isRecord(entry) || entry.isSidechain === true) return null;
    if (entry.type === 'system' && entry.subtype === 'compact_boundary') return { tokens: compactedTo(entry) };
    const tokens = entry.type === 'assistant' ? answerInput(entry.message) : null;
    return tokens === null ? null : { tokens };
  } catch {
    return null;
  }
}

// Older versions of Claude Code do not record the size a compaction leaves: unknown until the next answer.
function compactedTo(entry: Record<string, unknown>): number | null {
  const tokens = isRecord(entry.compactMetadata) ? entry.compactMetadata.postTokens : null;
  return typeof tokens === 'number' ? tokens : null;
}

// None for an answer Claude Code wrote itself (`<synthetic>`, an API error): it was sent nothing.
function answerInput(message: unknown): number | null {
  if (!isRecord(message) || !isRecord(message.usage)) return null;
  if (typeof message.model !== 'string' || message.model.startsWith('<')) return null;
  const { usage } = message;
  const counts = INPUT_KEYS.map((key) => usage[key]).filter((count): count is number => typeof count === 'number');
  return counts.length ? counts.reduce((sum, count) => sum + count, 0) : null;
}
