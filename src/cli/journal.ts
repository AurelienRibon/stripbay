import { checkNotHeld } from '../core/claim';
import { readCaller } from '../core/context';
import { nowIso, openStore, writeTx } from '../core/db';
import { StripbayError } from '../core/errors';
import { eventRef, parseEventRef } from '../core/event-refs';
import { addEntry } from '../core/journal';
import { readLiveSessions } from '../core/live';
import { dropLocalDelivery, localMergedHead, recordLocalDelivery, type LocalDelivery } from '../core/local-merges';
import { linkPr, mergedHeads } from '../core/prs';
import { handleRequest, openRequests } from '../core/requests';
import { getTicket } from '../core/tickets';
import type { EventKind, Ticket, TicketEvent } from '../core/types';
import { parseEnum } from '../core/validate';
import { arg, ATTACH_OPTIONS, BODY_OPTIONS, expectPositionals, parseCommand, readAttachments, readBody } from './args';
import { prHost } from '../git/pr-host';
import { deliver, readPrMessage, type Delivery, type LocalBranch } from './deliver';
import { uiUrl } from './format';
import { closeCommand, withReminders } from './open-requests';
import { planWake, wakeWith } from './wake';

const LOG_KINDS = ['progress', 'problem', 'solution', 'decision'] as const;

const ENTRY_OPTIONS = { ...BODY_OPTIONS, ...ATTACH_OPTIONS } as const;
const PR_OPTIONS = { pr: { type: 'string' }, 'pr-file': { type: 'string' } } as const;
const REQUEST_OPTIONS = { ...ENTRY_OPTIONS, close: { type: 'string' } } as const;

// stripbay log <id> <kind> "<title>" [--body|--body-file] [--attach]... [--link]...
export async function log(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, ENTRY_OPTIONS);
  expectPositionals('log', positionals, 3, 3);
  const kind = parseEnum(arg(positionals, 1), LOG_KINDS, 'kind');
  const event = await writeEntry(arg(positionals, 0), kind, arg(positionals, 2), values);
  return withReminders(`Logged ${kind} ${eventRef(event.id)} on ${event.ticketId}${artifactNote(event)}`, event);
}

// stripbay blocked <id> "<question>" ...
export async function blocked(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, ENTRY_OPTIONS);
  expectPositionals('blocked', positionals, 2, 2);
  const event = await writeEntry(arg(positionals, 0), 'question', arg(positionals, 1), values);
  return withReminders(
    `Asked on ${event.ticketId} (${eventRef(event.id)}), the ticket is blocked until the owner answers`,
    event,
  );
}

// stripbay request <id> "<what you need>" ...
// stripbay request <id> --close <request> ["<what unblocked it>"]
export async function request(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, REQUEST_OPTIONS);
  if (values.close !== undefined) {
    expectPositionals('request', positionals, 1, 2);
    return closeRequest(arg(positionals, 0), values.close, positionals[1] ?? '');
  }
  expectPositionals('request', positionals, 2, 2);
  const event = await writeEntry(arg(positionals, 0), 'request', arg(positionals, 1), values);
  const requested = [
    `Requested on ${event.ticketId} (${eventRef(event.id)}${artifactNote(event)}): the owner is called, the ticket stays yours, carry on.`,
    `Once you no longer need him for it: ${closeCommand(event)}`,
  ];
  return withReminders(requested.join('\n'), event);
}

// stripbay done <id> "<summary>" ... [--pr "<title>\n\n<description>" | --pr-file <path|->]
// Pushes the branch the caller stands on and opens its pull request first: the ticket only goes to review
// with the work delivered. The agent hands it over when it sees fit: its open requests go along, reminded.
export async function done(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, { ...ENTRY_OPTIONS, ...PR_OPTIONS });
  expectPositionals('done', positionals, 2, 2);
  const id = arg(positionals, 0);
  checkMayHandOver(id);
  const delivery = await deliver(process.cwd(), await readPrMessage(values), prHost(), mergedOf(id));
  const event = await writeEntry(id, 'summary', arg(positionals, 1), values, delivery);
  const handedOver = `${event.ticketId} handed over for review (${eventRef(event.id)}${artifactNote(event)}) ${uiUrl(`/t/${event.ticketId}`)}`;
  return withReminders(`${handedOver}\n${delivery.said}`, event);
}

// stripbay comment <id> "<text>" [--wake]: open to every session, holder or not. With --wake, a session wakes the
// agent of the ticket with it: nothing is written when it cannot.
export async function comment(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, { ...ENTRY_OPTIONS, wake: { type: 'boolean' } });
  expectPositionals('comment', positionals, 2, 2);
  const id = arg(positionals, 0);
  const wake = values.wake ? await planWake(id) : null;
  const event = await writeEntry(id, 'comment', arg(positionals, 1), values);
  return wake ? wakeWith(wake, event) : `Commented on ${event.ticketId} (${eventRef(event.id)})`;
}

interface EntryFlags {
  body?: string;
  'body-file'?: string;
  attach?: string[];
  link?: string[];
}

// `delivery`: what `done` made of the work, kept with the summary: the pull request linked to the ticket, or the
// branch Stripbay is to merge here.
async function writeEntry(
  id: string,
  kind: EventKind,
  title: string,
  flags: EntryFlags,
  delivery: Delivery | null = null,
): Promise<TicketEvent> {
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const ticket = getTicket(store, id); // fail on an unknown ticket before reading stdin
  // Journal entries that move the work forward belong to the session holding the ticket.
  if (kind !== 'comment') checkNotHeld(store, id, caller, live);
  const entry = { kind, title, body: await readBody(flags), attachments: readAttachments(flags) };
  return writeTx(store, () => {
    const at = nowIso();
    if (delivery?.url) {
      linkPr(store, ticket.id, delivery.url, caller, at);
      dropLocalDelivery(store, ticket.id);
    }
    if (delivery?.local) recordLocalDelivery(store, ticket.id, localDelivery(ticket, delivery.local), at);
    return addEntry(store, id, entry, caller);
  });
}

// Its commit is named as a squashed pull request is: by the --pr title, else the ticket's, with its id.
function localDelivery(ticket: Ticket, { message, ...branch }: LocalBranch): LocalDelivery {
  return { ...branch, subject: `${message?.title ?? ticket.title} (${ticket.id})`, body: message?.body ?? '' };
}

// The agent no longer needs the owner for a request of its own: he allowed it in its session, or it found
// another way.
function closeRequest(id: string, ref: string, note: string): string {
  const store = openStore();
  const live = readLiveSessions();
  const caller = readCaller(live);
  const ticket = getTicket(store, id);
  checkNotHeld(store, ticket.id, caller, live);
  const open = openRequests(store, ticket.id);
  const request = open.find((event) => event.id === parseEventRef(ref));
  if (!request) {
    const listed = open.map((event) => `${eventRef(event.id)} "${event.title}"`).join(', ');
    throw new StripbayError('invalid', `${ref} is not an open request of ${ticket.id}: ${listed || 'it has none'}`);
  }
  handleRequest(store, request.id, caller, note);
  return `Request ${eventRef(request.id)} of ${ticket.id} closed`;
}

// Fails before anything is pushed for a ticket that does not exist, or that another running session holds.
function checkMayHandOver(id: string): void {
  const store = openStore();
  const live = readLiveSessions();
  checkNotHeld(store, getTicket(store, id).id, readCaller(live), live);
}

// The commits the merged pull requests of the ticket ended on, and its branch merged here.
function mergedOf(id: string): Set<string> {
  const store = openStore();
  const ticketId = getTicket(store, id).id;
  const local = localMergedHead(store, ticketId);
  return new Set([...mergedHeads(store, ticketId), ...(local ? [local] : [])]);
}

function artifactNote(event: TicketEvent): string {
  const count = event.artifacts.length;
  return count ? `, ${count} artifact${count === 1 ? '' : 's'}` : '';
}
