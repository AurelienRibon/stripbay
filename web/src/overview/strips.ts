import type { TicketDetail, TicketEvent, TicketSummary } from '../../../src/core/types';
import { liveStatus } from '../lib/live-status';
import type { Tone } from '../lib/meta';
import { callKey, callKind, pivotOf, waitingSince, type Call, type CallKind } from './calls';

// A strip of the rack: a call for the owner, a ticket in the hands of an agent, one closed today, or one he set
// aside as waiting on someone else. A call comes with its whole ticket, the others with what a list knows of
// theirs. `key` names it for what it is: answered or closed, it is another strip. `id` names it as it moves in
// the rack: the ticket for the strip that follows its status from one designator to the next, which flies there,
// the strip itself for a call that comes on top of it (a request, a pull request that could not be merged).
export type Strip = CallStrip | TicketStrip;

export interface CallStrip {
  group: 'call';
  key: string;
  id: string;
  ticket: TicketDetail;
  call: Call;
}

export interface TicketStrip {
  group: 'working' | 'done' | 'waiting';
  key: string;
  id: string;
  ticket: TicketSummary;
}

export function callStrip(call: Call): CallStrip {
  const key = `call:${callKey(call)}`;
  const onTop = call.request !== null || callKind(call) === 'unmerged';
  return { group: 'call', key, id: onTop ? key : call.ticket.id, ticket: call.ticket, call };
}

export function ticketStrip(group: TicketStrip['group'], ticket: TicketSummary): TicketStrip {
  return { group, key: `${group}:${ticket.id}`, id: ticket.id, ticket };
}

// The strip to hold among those of the rack: the one held, as long as it is there, whatever arrives above it.
// Gone (answered, closed, folded away), the one that took its place, `place` being where it was, else the last.
export function stripToHold(strips: Strip[], held: string | null, place: number): Strip | null {
  return strips.find((strip) => strip.key === held) ?? strips[Math.min(place, strips.length - 1)] ?? null;
}

// Why a strip is in the rack, in a word. The color is the one of a call: the other strips say it with their glyph.
export function stripMode(strip: Strip): { label: string; tone: Tone } {
  if (strip.group === 'call') return CALL_MODES[callKind(strip.call)];
  if (strip.group === 'done') return { label: 'Done', tone: 'muted' };
  if (strip.group === 'waiting') return { label: 'Waiting on others', tone: 'teal' };
  const session = strip.ticket.sessions[0];
  if (!session) return { label: 'No agent on it', tone: 'muted' };
  return { label: session.live ? `Agent ${liveStatus(session.live).label}` : 'Session ended', tone: 'muted' };
}

// Since when a strip is where it is: a call waits, an agent last journaled, a ticket was closed or set aside.
export function stripSince(strip: Strip): string {
  if (strip.group === 'call') return waitingSince(strip.call);
  const { ticket } = strip;
  if (strip.group === 'done') return ticket.closedAt ?? ticket.updatedAt;
  if (strip.group === 'waiting') return ticket.waiting?.since ?? ticket.updatedAt;
  return ticket.lastEvent?.createdAt ?? ticket.updatedAt;
}

// What the sheet of a strip leads with: for a call what the agent wrote that the owner answers, for a ticket in
// progress the last step journaled, for one closed its last summary. Null when nobody wrote it: a pull request
// that could not be merged, a ticket set aside.
export function leadOf(strip: Strip, ticket: TicketDetail): TicketEvent | null {
  if (strip.group === 'call') return pivotOf(strip.call);
  if (strip.group === 'waiting') return null;
  const journal = ticket.events.filter(isOfTheWork);
  if (strip.group === 'working') return journal.at(-1) ?? null;
  return journal.findLast((event) => event.kind === 'summary') ?? null;
}

// What was journaled on a ticket besides what its sheet leads with, oldest first: how it got there.
export function backstory(ticket: TicketDetail, lead: TicketEvent | null): TicketEvent[] {
  return ticket.events.filter((event) => isOfTheWork(event) && event.id !== lead?.id);
}

// What people journaled of the work. A side question is beside it: its answer reads on the page of the ticket.
function isOfTheWork(event: TicketEvent): boolean {
  return event.kind !== 'system' && event.kind !== 'aside';
}

const CALL_MODES: Record<CallKind, { label: string; tone: Tone }> = {
  question: { label: 'Question', tone: 'amber' },
  request: { label: 'Request', tone: 'amber' },
  review: { label: 'Review', tone: 'violet' },
  unmerged: { label: 'Not merged', tone: 'red' },
};
