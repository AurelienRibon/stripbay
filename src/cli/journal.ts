import { checkNotHeld } from '../core/claim';
import { readCaller } from '../core/context';
import { nowIso, openStore, writeTx } from '../core/db';
import { DocketError } from '../core/errors';
import { eventRef, parseEventRef } from '../core/event-refs';
import { addEntry } from '../core/journal';
import { readLiveSessions } from '../core/live';
import { linkPr, mergedHeads } from '../core/prs';
import { handleRequest, openRequests } from '../core/requests';
import { getTicket } from '../core/tickets';
import type { EventKind, TicketEvent } from '../core/types';
import { parseEnum } from '../core/validate';
import { arg, ATTACH_OPTIONS, BODY_OPTIONS, expectPositionals, parseCommand, readAttachments, readBody } from './args';
import { ghHost } from '../github/gh';
import { deliver, readPrMessage } from './deliver';
import { uiUrl } from './format';
import { checkNoOpenRequest, closeCommand, withReminders } from './open-requests';

const LOG_KINDS = ['progress', 'problem', 'solution', 'decision'] as const;

const ENTRY_OPTIONS = { ...BODY_OPTIONS, ...ATTACH_OPTIONS } as const;
// Journal entries that move the work forward belong to the session holding the ticket.
const HELD_OPTIONS = { ...ENTRY_OPTIONS, force: { type: 'boolean' } } as const;
const REVIEW_OPTIONS = {
  ...HELD_OPTIONS,
  pr: { type: 'string' },
  'pr-file': { type: 'string' },
  'keep-requests-open': { type: 'boolean' },
} as const;
const REQUEST_OPTIONS = { ...HELD_OPTIONS, close: { type: 'string' } } as const;

// docket log <id> <kind> "<title>" [--body|--body-file] [--attach]... [--link]... [--force]
export async function log(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, HELD_OPTIONS);
  expectPositionals('log', positionals, 3, 3);
  const kind = parseEnum(arg(positionals, 1), LOG_KINDS, 'kind');
  const event = await writeEntry(arg(positionals, 0), kind, arg(positionals, 2), values);
  return withReminders(`Logged ${kind} ${eventRef(event.id)} on ${event.ticketId}${artifactNote(event)}`, event);
}

// docket blocked <id> "<question>" ... [--force]
export async function blocked(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, HELD_OPTIONS);
  expectPositionals('blocked', positionals, 2, 2);
  const event = await writeEntry(arg(positionals, 0), 'question', arg(positionals, 1), values);
  return withReminders(
    `Asked on ${event.ticketId} (${eventRef(event.id)}), the ticket is blocked until the owner answers`,
    event,
  );
}

// docket request <id> "<what you need>" ... [--force]
// docket request <id> --close <request> ["<what unblocked it>"] [--force]
export async function request(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, REQUEST_OPTIONS);
  if (values.close !== undefined) {
    expectPositionals('request', positionals, 1, 2);
    return closeRequest(arg(positionals, 0), values.close, positionals[1] ?? '', values.force ?? false);
  }
  expectPositionals('request', positionals, 2, 2);
  const event = await writeEntry(arg(positionals, 0), 'request', arg(positionals, 1), values);
  const requested = [
    `Requested on ${event.ticketId} (${eventRef(event.id)}${artifactNote(event)}): the owner is called, the ticket stays yours, carry on.`,
    `Once you no longer need him for it: ${closeCommand(event)}`,
  ];
  return withReminders(requested.join('\n'), event);
}

// docket review <id> "<summary>" ... [--pr "<title>\n\n<description>" | --pr-file <path|->]
//   [--keep-requests-open] [--force]
// Pushes the branch the caller stands on and opens its pull request first: the ticket only goes to review
// with the work delivered.
export async function review(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, REVIEW_OPTIONS);
  expectPositionals('review', positionals, 2, 2);
  const id = arg(positionals, 0);
  checkMayHandOver(id, values.force ?? false, values['keep-requests-open'] ?? false);
  const delivery = await deliver(process.cwd(), await readPrMessage(values), ghHost(), mergedOf(id));
  const event = await writeEntry(id, 'summary', arg(positionals, 1), values, delivery.url);
  const handedOver = `${event.ticketId} handed over for review (${eventRef(event.id)}${artifactNote(event)}) ${uiUrl(`/t/${event.ticketId}`)}`;
  return withReminders(`${handedOver}\n${delivery.said}`, event);
}

// docket comment <id> "<text>": open to every session, holder or not.
export async function comment(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, ENTRY_OPTIONS);
  expectPositionals('comment', positionals, 2, 2);
  const event = await writeEntry(arg(positionals, 0), 'comment', arg(positionals, 1), values);
  return `Commented on ${event.ticketId} (${eventRef(event.id)})`;
}

interface EntryFlags {
  body?: string;
  'body-file'?: string;
  attach?: string[];
  link?: string[];
  force?: boolean;
}

// `prUrl`: the pull request `review` delivered the work in, linked to the ticket with the summary.
async function writeEntry(
  id: string,
  kind: EventKind,
  title: string,
  flags: EntryFlags,
  prUrl: string | null = null,
): Promise<TicketEvent> {
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const ticket = getTicket(store, id); // fail on an unknown ticket before reading stdin
  if (kind !== 'comment') checkNotHeld(store, id, caller, live, flags.force ?? false);
  const entry = { kind, title, body: await readBody(flags), attachments: readAttachments(flags) };
  return writeTx(store, () => {
    if (prUrl) linkPr(store, ticket.id, prUrl, caller, nowIso());
    return addEntry(store, id, entry, caller);
  });
}

// The agent no longer needs the owner for a request of its own: he allowed it in its session, or it found
// another way.
function closeRequest(id: string, ref: string, note: string, force: boolean): string {
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const ticket = getTicket(store, id);
  checkNotHeld(store, ticket.id, caller, live, force);
  const open = openRequests(store, ticket.id);
  const request = open.find((event) => event.id === parseEventRef(ref));
  if (!request) {
    const listed = open.map((event) => `${eventRef(event.id)} "${event.title}"`).join(', ');
    throw new DocketError('invalid', `${ref} is not an open request of ${ticket.id}: ${listed || 'it has none'}`);
  }
  handleRequest(store, request.id, caller, note);
  return `Request ${eventRef(request.id)} of ${ticket.id} closed`;
}

// Fails before anything is pushed for a ticket that does not exist, that another running session holds, or that
// an agent hands over with a request still open, unless only the owner can still do it (`keepRequestsOpen`).
function checkMayHandOver(id: string, force: boolean, keepRequestsOpen: boolean): void {
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const ticket = getTicket(store, id);
  checkNotHeld(store, ticket.id, caller, live, force);
  if (caller.author === 'agent' && !keepRequestsOpen) checkNoOpenRequest(store, ticket.id);
}

// The commits the merged pull requests of the ticket ended on.
function mergedOf(id: string): Set<string> {
  const store = openStore();
  return mergedHeads(store, getTicket(store, id).id);
}

function artifactNote(event: TicketEvent): string {
  const count = event.artifacts.length;
  return count ? `, ${count} artifact${count === 1 ? '' : 's'}` : '';
}
