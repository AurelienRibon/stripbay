import type { TicketEvent } from '../../../src/core/types';
import { addEntry, type NewEntry } from './api';

// The comment being written in a composer, for a button that posts it with what it does. `sent` empties the
// composer.
export interface WrittenComment {
  entry: NewEntry;
  files: File[];
  sent: () => void;
}

// Null when nothing was written: nothing is posted.
export async function postWritten(ticketId: string, words: WrittenComment | null): Promise<void> {
  if (!words) return;
  await addEntry(ticketId, words.entry, words.files);
  words.sent();
}

// A journal entry has a one-line title and an optional markdown body. A comment typed in the UI is
// free markdown: its first line becomes the title, the rest the body, so `stripbay show` reads well.
export function commentEntry(text: string, files: File[]): NewEntry {
  const { title, body } = splitTitle(text);
  return { kind: 'comment', title: title || attachedTitle(files), body };
}

// The first line of what was typed, and the rest.
export function splitTitle(text: string): { title: string; body: string } {
  const source = text.trim();
  const newline = source.indexOf('\n');
  if (newline === -1) return { title: source, body: '' };
  return { title: source.slice(0, newline).trim(), body: source.slice(newline + 1).trim() };
}

// The markdown of an entry as it was written: title line, then body.
export function entryMarkdown(event: Pick<TicketEvent, 'title' | 'body'>): string {
  return event.body ? `${event.title}\n\n${event.body}` : event.title;
}

function attachedTitle(files: File[]): string {
  return files.length === 1 ? `Attached ${files[0]?.name ?? 'a file'}` : `Attached ${files.length} files`;
}
