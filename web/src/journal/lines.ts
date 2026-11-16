import type { JournalEntry } from '../../../src/core/types';
import { dayLabel } from '../lib/time';

// The Journal page as one list of lines: a heading per day, then its entries, so a new entry only adds a line.

export type JournalLine = { heading: string } | { entry: JournalEntry };

export function journalLines(entries: JournalEntry[], at: number): JournalLine[] {
  const lines: JournalLine[] = [];
  let day = '';
  for (const entry of entries) {
    const label = dayLabel(entry.at, at);
    if (label !== day) lines.push({ heading: label });
    day = label;
    lines.push({ entry });
  }
  return lines;
}

// Whether the entry says what was typed, in any of its words: title, source, ticket or what the tools said.
export function matchesQuery(entry: JournalEntry, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = [entry.title, entry.source, entry.ticketId ?? '', entry.ticketTitle ?? '', entry.detail]
    .join('\n')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

// "every 5 s", "every minute", "every hour".
export function cadence(everyMs: number): string {
  const seconds = Math.round(everyMs / 1000);
  if (seconds < 60) return `every ${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? 'every minute' : `every ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? 'every hour' : `every ${hours} h`;
}

// "15:42:08", local.
export function clockSeconds(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
