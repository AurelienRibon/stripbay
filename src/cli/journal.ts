import { parseArgs } from 'node:util';
import { readCaller } from '../core/context';
import { openStore } from '../core/db';
import { addEntry } from '../core/journal';
import { getTicket } from '../core/tickets';
import type { EventKind, TicketEvent } from '../core/types';
import { parseEnum } from '../core/validate';
import { arg, ATTACH_OPTIONS, BODY_OPTIONS, expectPositionals, readAttachments, readBody } from './args';
import { uiUrl } from './format';

const LOG_KINDS = ['progress', 'problem', 'solution', 'decision'] as const;

// docket log <id> <kind> "<title>" [--body|--body-file] [--attach]... [--link]...
export async function log(args: string[]): Promise<string> {
  const { id, rest, values } = parseEntryArgs('log', args, 2);
  const kind = parseEnum(arg(rest, 0), LOG_KINDS, 'kind');
  const event = await writeEntry(id, kind, arg(rest, 1), values);
  return `Logged ${kind} #${event.id} on ${event.ticketId}${artifactNote(event)}`;
}

// docket ask <id> "<question>" ...
export async function ask(args: string[]): Promise<string> {
  const { id, rest, values } = parseEntryArgs('ask', args, 1);
  const event = await writeEntry(id, 'question', arg(rest, 0), values);
  return `Asked on ${event.ticketId} (#${event.id}), the ticket is blocked until the owner answers`;
}

// docket done <id> "<summary>" ...
export async function done(args: string[]): Promise<string> {
  const { id, rest, values } = parseEntryArgs('done', args, 1);
  const event = await writeEntry(id, 'summary', arg(rest, 0), values);
  return `${event.ticketId} handed over for review (#${event.id}${artifactNote(event)}) ${uiUrl(`/t/${event.ticketId}`)}`;
}

// docket comment <id> "<text>"
export async function comment(args: string[]): Promise<string> {
  const { id, rest, values } = parseEntryArgs('comment', args, 1);
  const event = await writeEntry(id, 'comment', arg(rest, 0), values);
  return `Commented on ${event.ticketId} (#${event.id})`;
}

interface EntryFlags {
  body?: string;
  'body-file'?: string;
  attach?: string[];
  link?: string[];
}

// Splits `<id> <words...>` and the shared body/attachment flags.
function parseEntryArgs(command: string, args: string[], words: number) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { ...BODY_OPTIONS, ...ATTACH_OPTIONS },
  });
  expectPositionals(command, positionals, words + 1, words + 1);
  return { id: arg(positionals, 0), rest: positionals.slice(1), values };
}

async function writeEntry(id: string, kind: EventKind, title: string, flags: EntryFlags): Promise<TicketEvent> {
  const store = openStore();
  getTicket(store, id); // fail on an unknown ticket before reading stdin
  const entry = { kind, title, body: await readBody(flags), attachments: readAttachments(flags) };
  return addEntry(store, id, entry, readCaller());
}

function artifactNote(event: TicketEvent): string {
  const count = event.artifacts.length;
  return count ? `, ${count} artifact${count === 1 ? '' : 's'}` : '';
}
