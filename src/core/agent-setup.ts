import { findFromEnd, transcriptPath } from './transcript-tail';
import type { AgentSetup } from './types';
import { isRecord } from './validate';

// The model and effort a Claude Code session runs with, from the last turn of its transcript: each answer of
// the model records both, so a switch with /model or /effort shows from the next answer. The format is
// internal to Claude Code, like the session files: best-effort, null when unreadable or not found.
export function readAgentSetup(projectsDir: string, sessionId: string, cwd: string): AgentSetup | null {
  return findFromEnd(transcriptPath(projectsDir, sessionId, cwd), turnSetup);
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
