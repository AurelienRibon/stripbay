import { openStore } from '../core/db';
import { getJournalEntry, listJournal } from '../core/stripbay-journal';
import { StripbayError } from '../core/errors';
import { JOURNAL_SOURCES, type JournalEntry } from '../core/types';
import { parseEnum } from '../core/validate';
import { expectPositionals, JSON_OPTION, parseCommand } from './args';
import { toJson } from './format';

const DEFAULT_LIMIT = 50;
const DETAIL_LINES = 6; // of a problem in the list: `stripbay journal <entry>` prints the rest

// stripbay journal [<entry>] [--problems] [--since <when>] [--source <s>] [--limit <n>] [--json]
export function journal(args: string[]): string {
  const { values, positionals } = parseCommand(args, {
    problems: { type: 'boolean' },
    since: { type: 'string' },
    source: { type: 'string' },
    limit: { type: 'string' },
    ...JSON_OPTION,
  });
  expectPositionals('journal', positionals, 0, 1);
  const store = openStore();
  const [ref] = positionals;
  if (ref !== undefined) {
    const entry = getJournalEntry(store, entryId(ref));
    return values.json ? toJson(entry) : formatEntry(entry, Infinity);
  }
  const entries = listJournal(store, {
    problemsOnly: values.problems,
    since: values.since === undefined ? undefined : parseSince(values.since),
    source: values.source === undefined ? undefined : parseEnum(values.source, JOURNAL_SOURCES, 'source'),
    limit: values.limit === undefined ? DEFAULT_LIMIT : positiveNumber(values.limit, '--limit'),
  }).reverse();
  return values.json ? toJson(entries) : formatJournal(entries);
}

// 30m, 6h, 2d before now; 15:40 today; a date (2026-11-16) or a date and time, local.
export function parseSince(value: string, now: Date = new Date()): string {
  const ago = /^(\d+)([mhd])$/.exec(value);
  const unitMs = UNIT_MS.get(ago?.[2] ?? '');
  if (ago && unitMs) return new Date(now.getTime() - Number(ago[1]) * unitMs).toISOString();
  const time = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (time) {
    const today = new Date(now);
    today.setHours(Number(time[1]), Number(time[2]), 0, 0);
    return today.toISOString();
  }
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00` : value);
  if (!Number.isNaN(date.getTime())) return date.toISOString();
  throw new StripbayError('invalid', `Invalid --since "${value}", expected 30m, 6h, 2d, 15:40 or a date (2026-11-16)`);
}

const UNIT_MS = new Map([
  ['m', 60_000],
  ['h', 3_600_000],
  ['d', 86_400_000],
]);

function formatJournal(entries: JournalEntry[]): string {
  if (!entries.length) return 'Nothing in the journal for these filters.';
  const lines = entries.flatMap((entry) => formatEntry(entry, entry.kind === 'problem' ? DETAIL_LINES : 0));
  return [...lines, '', `${entries.length} entries, oldest first. stripbay journal <entry> prints one in full.`].join(
    '\n',
  );
}

// #2290 11-16 14:33:08 problem agents   Agent not launched on BAY-106 (x3 since 14:20)
// then up to `detailLines` of its detail, indented.
function formatEntry(entry: JournalEntry, detailLines: number): string {
  const ticket = entry.ticketId && !entry.title.includes(entry.ticketId) ? ` (${entry.ticketId})` : '';
  const repeated = entry.count > 1 ? ` (x${entry.count} since ${localTime(entry.firstAt)})` : '';
  const head = `#${entry.id} ${localDate(entry.at)} ${entry.kind.padEnd(7)} ${entry.source.padEnd(9)} ${entry.title}`;
  const detail = entry.detail ? entry.detail.split('\n') : [];
  const shown = detail.slice(0, detailLines).map((line) => `    ${line}`);
  const more =
    detail.length > shown.length && detailLines > 0 ? [`    ... stripbay journal ${entry.id} for the rest`] : [];
  return [`${head}${ticket}${repeated}`, ...shown, ...more].join('\n');
}

function entryId(ref: string): number {
  return positiveNumber(ref.replace(/^#/, ''), 'Journal entry');
}

function positiveNumber(value: string, label: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new StripbayError('invalid', `${label} must be a positive number`);
  return number;
}

// Local time, MM-DD HH:mm:ss.
function localDate(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${localTime(iso)}`;
}

function localTime(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
