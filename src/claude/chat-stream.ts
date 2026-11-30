import type { ChatStep } from '../core/chat-rules';
import { blocksOf, toolEntry, toolOutput, type JsonRecord } from '../core/conversation';
import { nowIso } from '../core/db';
import { isRecord } from '../core/validate';

// Reads what Claude Code prints during a turn of a print session (`--output-format stream-json
// --include-partial-messages`), one JSON record per line: the events of the API as the model writes, each
// message once whole, the results of its tools, then how the turn ended. Like the transcripts, the format is
// Claude Code's own: what is not understood is skipped.
export interface TurnReader {
  read(record: JsonRecord): ChatStep[]; // the steps of the agent a record tells
  failure(): string | null; // what the turn ended on, when it did not go through
}

// The model Claude Code names on a message it wrote itself: an API error, told as an answer.
const SYNTHETIC = '<synthetic>';

// `cwd`: the folder of the session, the paths of its tools are told from it.
export function turnReader(cwd: string, now: () => string = nowIso): TurnReader {
  const tools = new Map<string, number>(); // where the tool of each `tool_use` id is in the turn
  let entries = 1; // the prompt of the owner opens the turn
  let reported: string | null = null; // the last error Claude Code told as an answer
  let failure: string | null = null;

  const replyStarted = (text: string): ChatStep => {
    entries++;
    return { type: 'entry', entry: { kind: 'reply', at: now(), text } };
  };

  // The reply comes through the events of the API, as it is written.
  function written(event: unknown): ChatStep[] {
    if (!isRecord(event)) return [];
    const block = isRecord(event.content_block) ? event.content_block : {};
    const delta = isRecord(event.delta) ? event.delta : {};
    if (event.type === 'content_block_start' && block.type === 'text') {
      return [replyStarted(typeof block.text === 'string' ? block.text : '')];
    }
    if (event.type === 'content_block_delta' && delta.type === 'text_delta' && typeof delta.text === 'string') {
      return [{ type: 'text', text: delta.text }];
    }
    return [];
  }

  // A tool is told once its call is whole: its input is read from the message, not from its pieces.
  function called(message: JsonRecord): ChatStep[] {
    const blocks = blocksOf(message.content);
    if (message.model === SYNTHETIC) reported = blocks.map((block) => block.text).find(isText) ?? reported;
    return blocks.flatMap((block): ChatStep[] => {
      const tool = toolEntry(block, now(), cwd);
      if (!tool) return [];
      if (typeof block.id === 'string') tools.set(block.id, entries);
      entries++;
      return [{ type: 'entry', entry: tool }];
    });
  }

  function returned(message: JsonRecord): ChatStep[] {
    return blocksOf(message.content).flatMap((block): ChatStep[] => {
      const index = typeof block.tool_use_id === 'string' ? tools.get(block.tool_use_id) : undefined;
      return block.type === 'tool_result' && index !== undefined ? [{ type: 'result', index, ...shown(block) }] : [];
    });
  }

  function shown(block: JsonRecord): { output: string; error: boolean } {
    const { output, error } = toolOutput(block);
    return { output: output ?? '', error };
  }

  function ended(record: JsonRecord): string | null {
    if (record.is_error !== true) return null;
    if (isText(record.result)) return record.result;
    return reported ?? `Claude Code ended the turn early (${String(record.subtype ?? 'unknown')})`;
  }

  return {
    read(record) {
      // What a subagent says and does stays in its own thread.
      if (typeof record.parent_tool_use_id === 'string') return [];
      const message = isRecord(record.message) ? record.message : {};
      if (record.type === 'stream_event') return written(record.event);
      if (record.type === 'assistant') return called(message);
      if (record.type === 'user') return returned(message);
      if (record.type === 'result') failure = ended(record);
      return [];
    },
    failure: () => failure,
  };
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}
