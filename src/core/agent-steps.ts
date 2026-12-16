import { readBackgroundShells } from './background-shells';
import { claudeProjectsDir } from './config';
import { blocksOf, isFiller, parseRecord, toolSummary, type JsonRecord } from './conversation';
import type { Store } from './db';
import { StripbayError } from './errors';
import { SHELL, type LiveMap } from './live';
import { workedOn } from './sessions';
import { getTicket } from './tickets';
import { readFromEnd, transcriptPath } from './transcript-tail';
import type { AgentStep, AgentStepKind, AgentTurn, AgentWords, SessionActivity } from './types';
import { isRecord } from './validate';

// What an agent does now, for the ticker at the bottom of its ticket's timeline: its last steps, read from the
// end of the transcript Claude Code writes as it goes, and the last words it wrote there, for the top of the
// ticket. The agent reports nothing for it. Best-effort like the rest of the transcript: anything unreadable is
// skipped.

// The step it runs and the three before it.
const STEPS = 4;
// A shorter thought is the pause between two tools, not a step of its own.
const THOUGHT_FROM_MS = 5000;

const KINDS: ReadonlyMap<string, AgentStepKind> = new Map([
  ['Bash', 'command'],
  ['Monitor', 'command'],
  ['Read', 'read'],
  ['Edit', 'edit'],
  ['MultiEdit', 'edit'],
  ['Write', 'edit'],
  ['NotebookEdit', 'edit'],
  ['Grep', 'search'],
  ['Glob', 'search'],
  ['WebFetch', 'web'],
  ['WebSearch', 'web'],
  ['Agent', 'agent'],
  ['Task', 'agent'],
]);

// Null when the session is not running anymore: there is nothing to follow.
export function ticketActivity(
  store: Store,
  ref: string,
  sessionId: string,
  live: LiveMap,
  projectsDir: string = claudeProjectsDir(),
): SessionActivity | null {
  const ticket = getTicket(store, ref);
  if (!workedOn(store, ticket.id, sessionId)) {
    throw new StripbayError('not_found', `No session ${sessionId} worked on ${ticket.id}`);
  }
  const session = live.get(sessionId);
  if (!session) return null;
  const path = transcriptPath(projectsDir, sessionId, session.cwd);
  return {
    status: session.status,
    apiError: session.apiError,
    ...readSteps(path),
    // Claude Code says something runs in the background, the transcript says what.
    shells: session.status === SHELL ? readBackgroundShells(path, session.startedAt) : [],
  };
}

type StepsRead = Pick<SessionActivity, 'steps' | 'said' | 'turn'>;

// The last steps of the transcript, oldest first, the last words of the agent and the turn they lead to: the
// window read grows until it holds enough steps, and words.
export function readSteps(path: string): StepsRead {
  const lastSteps = (lines: string[], last: boolean): StepsRead | null => {
    const { steps, said, turn } = stepsOf(lines);
    const kept = steps.slice(-STEPS);
    return (kept.length === STEPS && said) || last ? { steps: kept, said, turn } : null;
  };
  return readFromEnd(path, lastSteps) ?? { steps: [], said: null, turn: { startedAt: null, endedAt: null } };
}

// Claude Code opens a turn with the prompt or the notification that wakes the session up, marked with its
// place among the turns, and closes it with how long it lasted. A turn cut short is never closed.
function stepsOf(lines: string[]): StepsRead {
  const steps: AgentStep[] = [];
  const running = new Map<string, AgentStep>();
  let said: AgentWords | null = null;
  let turn: AgentTurn = { startedAt: null, endedAt: null };
  for (const line of lines) {
    const record = parseRecord(line);
    if (!record || record.isSidechain === true) continue;
    const at = typeof record.timestamp === 'string' ? record.timestamp : '';
    const blocks = blocksOf(isRecord(record.message) ? record.message.content : null);
    if (record.type === 'assistant') steps.push(...assistantSteps(record, blocks, at, running));
    if (record.type === 'assistant') said = wordsOf(record, blocks, at) ?? said;
    if (record.type === 'user') endSteps(blocks, at, running);
    if (record.type === 'user' && isRecord(record.turnPosition)) turn = { startedAt: at, endedAt: null };
    if (record.type === 'system' && record.subtype === 'turn_duration') turn = { ...turn, endedAt: at };
  }
  return { steps, said, turn };
}

// What the agent wrote in that record. Null for one with no text, and for what Claude Code wrote in its name: a
// filler answer, an API error (the session says it stopped on one).
function wordsOf(record: JsonRecord, blocks: JsonRecord[], at: string): AgentWords | null {
  if (record.isApiErrorMessage === true || (isRecord(record.message) && isFiller(record, record.message))) return null;
  const text = blocks
    .flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text.trim()] : []))
    .filter(Boolean)
    .join('\n\n');
  return text ? { text, at } : null;
}

function assistantSteps(
  record: JsonRecord,
  blocks: JsonRecord[],
  at: string,
  running: Map<string, AgentStep>,
): AgentStep[] {
  const cwd = typeof record.cwd === 'string' ? record.cwd : '';
  return blocks.flatMap((block): AgentStep[] => {
    if (block.type === 'thinking') return thought(record, at);
    if (block.type !== 'tool_use' || typeof block.id !== 'string' || typeof block.name !== 'string') return [];
    const input = isRecord(block.input) ? block.input : {};
    const kind = KINDS.get(block.name) ?? 'tool';
    const step: AgentStep = {
      id: block.id,
      kind,
      label: toolLabel(block.name, input, cwd),
      at,
      endedAt: null,
      error: false,
    };
    running.set(block.id, step);
    return [step];
  });
}

// Claude Code keeps how long the model thought, rarely what: the step says how long, from when it started.
function thought(record: JsonRecord, at: string): AgentStep[] {
  const ms = record.thinkingDurationMs;
  const end = Date.parse(at);
  if (typeof ms !== 'number' || ms < THOUGHT_FROM_MS || Number.isNaN(end)) return [];
  const id = typeof record.uuid === 'string' ? record.uuid : at;
  const start = new Date(end - ms).toISOString();
  return [{ id, kind: 'thought', label: 'Thought', at: start, endedAt: at, error: false }];
}

function endSteps(blocks: JsonRecord[], at: string, running: Map<string, AgentStep>): void {
  for (const block of blocks) {
    if (block.type !== 'tool_result' || typeof block.tool_use_id !== 'string') continue;
    const step = running.get(block.tool_use_id);
    if (!step) continue;
    step.endedAt = at;
    step.error = block.is_error === true;
    running.delete(block.tool_use_id);
  }
}

// A command says what it does in its description; another tool, which tool on what. An MCP tool goes by its
// own name: `mcp__claude-in-chrome__navigate` reads "navigate".
function toolLabel(name: string, input: JsonRecord, cwd: string): string {
  const summary = toolSummary(input, cwd);
  if (name === 'Bash' && summary) return summary;
  const tool = name.startsWith('mcp__') ? (name.split('__').at(-1) ?? name) : name;
  return summary ? `${tool} ${summary}` : tool;
}
