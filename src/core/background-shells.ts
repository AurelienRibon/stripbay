import { blocksOf, parseRecord, toolSummary, type JsonRecord } from './conversation';
import { readFromEnd } from './transcript-tail';
import type { BackgroundShell } from './types';
import { isRecord } from './validate';

// The commands a session sitting there still runs in the background, read from its transcript: Claude Code only
// says that something runs, its claim or the work the session waits on. Best-effort like the rest of the
// transcript: anything unreadable is skipped.
//
// Claude Code records a command sent to the background with the id of its task, and its end with a notification of
// that task (queued for the session, then in the prompt that delivers it), or with the result of the TaskStop that
// stopped it. A command started before the process is gone with the process before.

// A line about none of them is not parsed.
const MENTIONS = ['"Bash"', '"backgroundTaskId"', '"task_id"', '<task-notification>'];

// Oldest first. `since`: when the process of the session started.
export function readBackgroundShells(path: string, since: string): BackgroundShell[] {
  const from = Date.parse(since) || 0;
  const read = (lines: string[], last: boolean) => (last || reachesBack(lines, from) ? running(lines, from) : null);
  return readFromEnd(path, read) ?? [];
}

function running(lines: string[], from: number): BackgroundShell[] {
  const commands = new Map<string, BackgroundShell>(); // by tool use id
  const shells = new Map<string, BackgroundShell>(); // by task id
  for (const line of lines) {
    if (!MENTIONS.some((mention) => line.includes(mention))) continue;
    const record = parseRecord(line);
    if (!record || record.isSidechain === true) continue;
    for (const [toolUseId, command] of commandsOf(record)) commands.set(toolUseId, command);
    const started = startedShell(record, commands);
    if (started && Date.parse(started.at) >= from) shells.set(started.id, started);
    for (const id of endedTasks(record)) shells.delete(id);
  }
  return [...shells.values()];
}

// The commands the agent runs, by tool use id: any of them may go to the background, sent there or timed out.
function commandsOf(record: JsonRecord): [string, BackgroundShell][] {
  if (record.type !== 'assistant' || typeof record.timestamp !== 'string') return [];
  const at = record.timestamp;
  const cwd = typeof record.cwd === 'string' ? record.cwd : '';
  return blocksOf(isRecord(record.message) ? record.message.content : null).flatMap((block) => {
    if (block.type !== 'tool_use' || block.name !== 'Bash' || typeof block.id !== 'string') return [];
    const label = toolSummary(isRecord(block.input) ? block.input : {}, cwd) || 'Command';
    return [[block.id, { id: block.id, label, at }]];
  });
}

// The result of a command sent to the background holds the id of its task.
function startedShell(record: JsonRecord, commands: Map<string, BackgroundShell>): BackgroundShell | null {
  const result = record.toolUseResult;
  if (record.type !== 'user' || !isRecord(result) || typeof result.backgroundTaskId !== 'string') return null;
  const message = isRecord(record.message) ? record.message.content : null;
  const toolUseId = blocksOf(message).find((block) => block.type === 'tool_result')?.tool_use_id;
  const command = typeof toolUseId === 'string' ? commands.get(toolUseId) : undefined;
  return command ? { ...command, id: result.backgroundTaskId } : null;
}

// Tasks over: notified with a status (completed, failed, killed...), or stopped by TaskStop. A monitor's event is
// notified without one.
function endedTasks(record: JsonRecord): string[] {
  const result = record.toolUseResult;
  if (record.type === 'user' && isRecord(result) && typeof result.task_id === 'string') return [result.task_id];
  const text = notificationText(record);
  if (!text) return [];
  return text.split('</task-notification>').flatMap((notice) => {
    const id = /<task-id>([^<]+)<\/task-id>/.exec(notice)?.[1];
    return id && notice.includes('<status>') ? [id] : [];
  });
}

function notificationText(record: JsonRecord): string | null {
  const { type, content, attachment, message } = record;
  if (type === 'queue-operation') return typeof content === 'string' ? content : null;
  if (type === 'attachment' && isRecord(attachment))
    return typeof attachment.prompt === 'string' ? attachment.prompt : null;
  if (type === 'user' && isRecord(message)) return typeof message.content === 'string' ? message.content : null;
  return null;
}

// Whether the window goes back before the process started: its first line with a time is older.
function reachesBack(lines: string[], from: number): boolean {
  for (const line of lines) {
    const at = parseRecord(line)?.timestamp;
    if (typeof at === 'string') return Date.parse(at) < from;
  }
  return false;
}
