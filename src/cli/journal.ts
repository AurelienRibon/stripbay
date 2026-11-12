import { checkNotHeld } from '../core/claim';
import { readCaller } from '../core/context';
import { nowIso, openStore, writeTx } from '../core/db';
import { addEntry } from '../core/journal';
import { readLiveSessions } from '../core/live';
import { linkPr } from '../core/prs';
import { getTicket } from '../core/tickets';
import type { EventKind, TicketEvent } from '../core/types';
import { parseEnum } from '../core/validate';
import { arg, ATTACH_OPTIONS, BODY_OPTIONS, expectPositionals, parseCommand, readAttachments, readBody } from './args';
import { uiUrl } from './format';

const LOG_KINDS = ['progress', 'problem', 'solution', 'decision'] as const;

const ENTRY_OPTIONS = { ...BODY_OPTIONS, ...ATTACH_OPTIONS } as const;
// Journal entries that move the work forward belong to the session holding the ticket.
const HELD_OPTIONS = { ...ENTRY_OPTIONS, force: { type: 'boolean' } } as const;

// docket log <id> <kind> "<title>" [--body|--body-file] [--attach]... [--link]... [--force]
export async function log(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, HELD_OPTIONS);
  expectPositionals('log', positionals, 3, 3);
  const kind = parseEnum(arg(positionals, 1), LOG_KINDS, 'kind');
  const event = await writeEntry(arg(positionals, 0), kind, arg(positionals, 2), values);
  return `Logged ${kind} #${event.id} on ${event.ticketId}${artifactNote(event)}`;
}

// docket ask <id> "<question>" ... [--force]
export async function ask(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, HELD_OPTIONS);
  expectPositionals('ask', positionals, 2, 2);
  const event = await writeEntry(arg(positionals, 0), 'question', arg(positionals, 1), values);
  return `Asked on ${event.ticketId} (#${event.id}), the ticket is blocked until the owner answers`;
}

// docket done <id> "<summary>" ... [--pr <url>]... [--force]
export async function done(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, { ...HELD_OPTIONS, pr: { type: 'string', multiple: true } });
  expectPositionals('done', positionals, 2, 2);
  const event = await writeEntry(arg(positionals, 0), 'summary', arg(positionals, 1), values);
  return `${event.ticketId} handed over for review (#${event.id}${artifactNote(event)}) ${uiUrl(`/t/${event.ticketId}`)}`;
}

// docket comment <id> "<text>": open to every session, holder or not.
export async function comment(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, ENTRY_OPTIONS);
  expectPositionals('comment', positionals, 2, 2);
  const event = await writeEntry(arg(positionals, 0), 'comment', arg(positionals, 1), values);
  return `Commented on ${event.ticketId} (#${event.id})`;
}

interface EntryFlags {
  body?: string;
  'body-file'?: string;
  attach?: string[];
  link?: string[];
  force?: boolean;
  pr?: string[]; // done only: the pull requests, linked to the ticket with the summary
}

async function writeEntry(id: string, kind: EventKind, title: string, flags: EntryFlags): Promise<TicketEvent> {
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const ticket = getTicket(store, id); // fail on an unknown ticket before reading stdin
  if (kind !== 'comment') checkNotHeld(store, id, caller, live, flags.force ?? false);
  const entry = { kind, title, body: await readBody(flags), attachments: readAttachments(flags) };
  return writeTx(store, () => {
    const at = nowIso();
    for (const url of flags.pr ?? []) linkPr(store, ticket.id, url, caller, at);
    return addEntry(store, id, entry, caller);
  });
}

function artifactNote(event: TicketEvent): string {
  const count = event.artifacts.length;
  return count ? `, ${count} artifact${count === 1 ? '' : 's'}` : '';
}
