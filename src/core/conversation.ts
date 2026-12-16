import { readFileSync } from 'node:fs';
import { claudeProjectsDir } from './config';
import type { Store } from './db';
import { StripbayError } from './errors';
import { workedOn } from './sessions';
import { getTicket } from './tickets';
import { findTranscript, readFromEnd } from './transcript-tail';
import type { ConversationEntry, ConversationTool } from './types';
import { isRecord } from './validate';

// The conversation of a Claude Code session, read from the transcript Claude Code writes as it goes:
// `<projects>/<folder of the directory it started in>/<session id>.jsonl`, one JSON record per line. Like the
// live session files, the format is internal to Claude Code: only the messages are read (they follow the
// Messages API), anything else is skipped, never an error. Tool inputs and outputs are cut to their start.

const CUT_AT = 2000;
// What Claude Code writes as the user's turn when a turn is interrupted: "[Request interrupted by user]", or
// "... for tool use".
const INTERRUPTED = '[Request interrupted by user';
// The model Claude Code names on an answer it wrote itself.
const SYNTHETIC = '<synthetic>';
const SUMMARY_KEYS = ['description', 'file_path', 'notebook_path', 'pattern', 'query', 'url', 'skill', 'command'];

// Only the sessions that worked on the ticket: the panel opens no other transcript.
export function ticketConversation(store: Store, ref: string, sessionId: string): ConversationEntry[] {
  const ticket = getTicket(store, ref);
  if (!workedOn(store, ticket.id, sessionId)) {
    throw new StripbayError('not_found', `No session ${sessionId} worked on ${ticket.id}`);
  }
  return readConversation(sessionId);
}

export function readConversation(sessionId: string, dir: string = claudeProjectsDir()): ConversationEntry[] {
  const path = findTranscript(dir, sessionId);
  if (!path) throw new StripbayError('not_found', `Claude Code keeps no transcript of the session ${sessionId}`);
  return conversationAt(path);
}

// The conversation of the transcript at that path, when the folder it is in is known.
export function conversationAt(path: string): ConversationEntry[] {
  return entriesOf(readFileSync(path, 'utf8').split('\n'));
}

// The last entries of the conversation, oldest first, read from the end of the transcript only. None when Claude
// Code keeps no transcript of the session.
export function recentConversation(
  sessionId: string,
  count: number,
  dir: string = claudeProjectsDir(),
): ConversationEntry[] {
  const path = findTranscript(dir, sessionId);
  if (!path) return [];
  const lastEntries = (lines: string[], last: boolean): ConversationEntry[] | null => {
    const entries = entriesOf(lines);
    return entries.length >= count || last ? entries.slice(-count) : null;
  };
  return readFromEnd(path, lastEntries) ?? [];
}

// What the conversation holds since `since`, oldest first, read from the end of the transcript only. Nothing when
// Claude Code keeps no transcript of the session.
export function conversationSince(
  sessionId: string,
  since: string,
  dir: string = claudeProjectsDir(),
): ConversationEntry[] {
  const path = findTranscript(dir, sessionId);
  if (!path) return [];
  const later = (lines: string[], last: boolean): ConversationEntry[] | null => {
    const entries = entriesOf(lines);
    const reachesBack = entries.some((entry) => entry.at !== '' && entry.at <= since);
    return reachesBack || last ? entries.filter((entry) => entry.at > since) : null;
  };
  return readFromEnd(path, later) ?? [];
}

export type JsonRecord = Record<string, unknown>;

// The last line may be half written while the session works.
export function parseRecord(line: string): JsonRecord | null {
  try {
    const data: unknown = JSON.parse(line);
    return isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

function entriesOf(lines: string[]): ConversationEntry[] {
  const entries: ConversationEntry[] = [];
  const tools = new Map<string, ConversationTool>();
  for (const line of lines) {
    const record = parseRecord(line);
    if (record && record.isSidechain !== true) entries.push(...recordEntries(record, tools));
  }
  return entries;
}

function recordEntries(record: JsonRecord, tools: Map<string, ConversationTool>): ConversationEntry[] {
  const at = typeof record.timestamp === 'string' ? record.timestamp : '';
  const message = isRecord(record.message) ? record.message : {};
  const cwd = typeof record.cwd === 'string' ? record.cwd : '';
  if (record.type === 'assistant') {
    return isFiller(record, message) ? [] : assistantEntries(blocksOf(message.content), at, cwd, tools);
  }
  if (record.type === 'user') {
    collectToolResults(blocksOf(message.content), tools);
    return turnEntries(record, textOf(message.content), at);
  }
  // A message sent while the agent was busy reaches it this way.
  if (record.type === 'attachment' && isRecord(record.attachment) && record.attachment.type === 'queued_command') {
    return turnEntries(record.attachment, textOf(record.attachment.prompt), at);
  }
  return [];
}

function assistantEntries(
  blocks: JsonRecord[],
  at: string,
  cwd: string,
  tools: Map<string, ConversationTool>,
): ConversationEntry[] {
  return blocks.flatMap((block): ConversationEntry[] => {
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      return [{ kind: 'reply', at, text: block.text }];
    }
    const tool = toolEntry(block, at, cwd);
    if (!tool || typeof block.id !== 'string') return [];
    tools.set(block.id, tool);
    return [tool];
  });
}

function collectToolResults(blocks: JsonRecord[], tools: Map<string, ConversationTool>): void {
  for (const block of blocks) {
    const tool = block.type === 'tool_result' && typeof block.tool_use_id === 'string' && tools.get(block.tool_use_id);
    if (tool) Object.assign(tool, toolOutput(block));
  }
}

// An answer Claude Code wrote itself to keep the turns alternating ("No response requested." after an
// interruption): nothing the agent said. An API error it reports the same way is kept, it tells why a turn ended.
export function isFiller(record: JsonRecord, message: JsonRecord): boolean {
  return message.model === SYNTHETIC && record.isApiErrorMessage !== true;
}

// A user turn is what the owner typed (or the launch prompt), an event that woke the agent up, or text
// Claude Code injected that nobody wrote (skills, reminders, command outputs).
function turnEntries(turn: JsonRecord, text: string, at: string): ConversationEntry[] {
  if (turn.isCompactSummary === true) return [{ kind: 'notice', at, text: 'Context compacted' }];
  if (!text || turn.isMeta === true) return [];
  if (text.startsWith(INTERRUPTED)) return [{ kind: 'notice', at, text: 'Interrupted' }];
  const origin = isRecord(turn.origin) && typeof turn.origin.kind === 'string' ? turn.origin.kind : null;
  if (origin === 'task-notification') return [{ kind: 'notice', at, text: notificationSummary(text) }];
  // Transcripts written before `origin` existed: injected text comes in tags.
  if (origin === 'human' || (origin === null && !text.startsWith('<'))) {
    return [{ kind: 'prompt', at, text: promptText(text) }];
  }
  return [];
}

export function blocksOf(content: unknown): JsonRecord[] {
  return Array.isArray(content) ? content.filter(isRecord) : [];
}

// The tool a `tool_use` block calls, its result still to come. Null for any other block.
export function toolEntry(block: JsonRecord, at: string, cwd: string): ConversationTool | null {
  if (block.type !== 'tool_use' || typeof block.name !== 'string') return null;
  const input = isRecord(block.input) ? block.input : {};
  return {
    kind: 'tool',
    at,
    name: block.name,
    summary: toolSummary(input, cwd),
    input: cut(typeof input.command === 'string' ? input.command : JSON.stringify(input, null, 2)),
    output: null,
    error: false,
  };
}

// What a `tool_result` block says its tool returned.
export function toolOutput(block: JsonRecord): Pick<ConversationTool, 'output' | 'error'> {
  const images = blocksOf(block.content).some((each) => each.type === 'image');
  return { output: cut(textOf(block.content) || (images ? '[image]' : '')), error: block.is_error === true };
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  return blocksOf(content)
    .flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : []))
    .join('\n');
}

// The first of the usual inputs that says what the call is about, relative to the session's folder.
export function toolSummary(input: JsonRecord, cwd: string): string {
  const value = SUMMARY_KEYS.map((key) => input[key]).find((each) => typeof each === 'string' && each.trim());
  const line = typeof value === 'string' ? (value.trim().split('\n')[0] ?? '') : '';
  return cwd && line.startsWith(`${cwd}/`) ? line.slice(cwd.length + 1) : line;
}

// A slash command reads as typed: "/stripbay Work on BAY-42...".
function promptText(text: string): string {
  const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(text)?.[1];
  if (!name) return text;
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1] ?? '';
  return `${name.trim()} ${args.trim()}`.trim();
}

function notificationSummary(text: string): string {
  const summary = /<summary>([\s\S]*?)<\/summary>/.exec(text)?.[1]?.trim();
  return (
    summary ||
    text
      .replace(/<[^>]+>/g, ' ')
      .trim()
      .split('\n')[0] ||
    'Notification'
  );
}

function cut(text: string): string {
  return text.length > CUT_AT ? `${text.slice(0, CUT_AT)}\n… ${text.length - CUT_AT} more characters` : text;
}
