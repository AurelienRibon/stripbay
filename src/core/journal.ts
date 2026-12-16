import { checkAttachments, storeAttachments, type Attachment } from './artifacts';
import type { Caller } from './context';
import { nowIso, writeTx, type Store } from './db';
import { StripbayError } from './errors';
import { getEvent, insertEvent } from './events';
import { recordAgent } from './sessions';
import { changeStatus, getTicket } from './tickets';
import type { EventKind, TicketEvent, TicketStatus } from './types';
import { requireText } from './validate';

export interface NewEntry {
  kind: EventKind;
  title: string;
  body?: string;
  attachments?: Attachment[];
}

// A question blocks the ticket until the user answers; a summary hands it over for review.
const STATUS_AFTER: Partial<Record<EventKind, TicketStatus>> = { question: 'blocked', summary: 'review' };

// Adds a journal entry (any kind but system and aside) with its artifacts, and applies the status it implies.
export function addEntry(store: Store, ticketRef: string, entry: NewEntry, caller: Caller): TicketEvent {
  if (entry.kind === 'system') throw new StripbayError('invalid', 'System events are written by Stripbay itself');
  if (entry.kind === 'aside')
    throw new StripbayError('invalid', 'A side question is asked from the page of the ticket');
  const title = requireText(entry.title, 'Title');
  const attachments = entry.attachments ?? [];
  checkAttachments(attachments);
  const eventId = writeTx(store, () => {
    const at = nowIso();
    const ticket = getTicket(store, ticketRef);
    const id = insertEvent(store, ticket.id, { kind: entry.kind, title, body: entry.body }, caller, at);
    storeAttachments(store, ticket.id, id, attachments, at);
    const status = STATUS_AFTER[entry.kind];
    // Before the status change, which ends the claim. A comment is a word on the ticket, not work on it: its
    // session does not become one of the ticket's agents.
    if (entry.kind !== 'comment') recordAgent(store, ticket.id, caller, at);
    if (status) changeStatus(store, ticket, status, caller, at);
    return id;
  });
  return getEvent(store, eventId);
}
