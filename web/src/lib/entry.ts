import type { TicketEvent } from '../../../src/core/types';
import type { NewEntry } from './api';

// A journal entry has a one-line title and an optional markdown body. A comment typed in the UI is
// free markdown: its first line becomes the title, the rest the body, so `docket show` reads well.
export function commentEntry(text: string, files: File[]): NewEntry {
  const source = text.trim();
  const newline = source.indexOf('\n');
  const title = newline === -1 ? source : source.slice(0, newline).trim();
  const body = newline === -1 ? '' : source.slice(newline + 1).trim();
  return { kind: 'comment', title: title || attachedTitle(files), body };
}

// The markdown of an entry as it was written: title line, then body.
export function entryMarkdown(event: Pick<TicketEvent, 'title' | 'body'>): string {
  return event.body ? `${event.title}\n\n${event.body}` : event.title;
}

function attachedTitle(files: File[]): string {
  return files.length === 1 ? `Attached ${files[0]?.name ?? 'a file'}` : `Attached ${files.length} files`;
}
