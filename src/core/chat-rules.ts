import type { ChatEntry, ChatEvent } from './types';

// Rules of the chat that need no database: shared by the server and the web UI.

// What the agent does during a turn, one step at a time.
export type ChatStep = Exclude<ChatEvent, { type: 'turn' | 'end' }>;

// The turn after one more step of the agent. The server keeps it to send it whole to a page that opens, the web
// UI to show it.
export function applyChatStep(entries: ChatEntry[], step: ChatStep): ChatEntry[] {
  if (step.type === 'entry') return [...entries, step.entry];
  if (step.type === 'text') return entries.map((entry, index) => written(entry, index === entries.length - 1, step));
  return entries.map((entry, index) =>
    index === step.index && entry.kind === 'tool' ? { ...entry, output: step.output, error: step.error } : entry,
  );
}

// The reply being written is the last step of the turn.
function written(entry: ChatEntry, last: boolean, step: { text: string }): ChatEntry {
  return last && entry.kind === 'reply' ? { ...entry, text: entry.text + step.text } : entry;
}
