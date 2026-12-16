import { isOpenRequest } from '../../../src/core/request-rules';
import type { AgentWords, TicketDetail, TicketEvent, TicketSession } from '../../../src/core/types';
import type { Tone } from '../lib/meta';
import type { TickerTone } from '../lib/ticker';
import { inReplyTo, isHandover, journaledSince } from './inReplyTo';

// Where a ticket in the hands of an agent stands, for the owner who opens it: what he asked the agent and what it
// journaled, as they came, then the last words it wrote in its conversation. The round is the one the agent still
// has in hand, since it last handed the ticket over with a summary or a question.
export interface Progress {
  thread: ThreadItem[]; // oldest first
  since: string; // when the round began for the agent
}

// asked: what the agent was asked. step: what it journaled. earlier: the steps left out before those shown, by
// the last of them.
export type ThreadItem =
  { kind: 'asked' | 'step'; event: TicketEvent } | { kind: 'earlier'; event: TicketEvent; count: number };

// Steps shown: the latest ones tell where it is, the timeline tells the rest.
const STEPS_SHOWN = 3;

// Null when the ticket is in no agent's hands: the banner of its status, or nothing, tells where it stands.
// A ticket to do is in an agent's hands once the owner sent it back with words: they wait for the agent there.
// Under a request of the agent, which quotes what it was asked, the thread does not again.
export function progressOf(
  ticket: Pick<TicketDetail, 'status' | 'events' | 'sessions' | 'createdAt'>,
): Progress | null {
  if (ticket.status !== 'doing' && ticket.status !== 'todo') return null;
  const handover = ticket.events.findLast(isHandover);
  const asked = inReplyTo(ticket, null);
  if (ticket.status === 'todo' && !(handover && asked.length)) return null;
  const quoted = ticket.events.some(isOpenRequest);
  return { thread: threadOf(quoted ? [] : asked, journaledSince(ticket)), since: roundStart(ticket, handover, asked) };
}

// When the round began for the agent: at the first thing asked of it or done by another since it handed the ticket
// over (the owner's words, or his sending it back without any), else at the handover. A first round began with the
// ticket.
function roundStart(
  ticket: Pick<TicketDetail, 'events' | 'createdAt'>,
  handover: TicketEvent | undefined,
  asked: TicketEvent[],
): string {
  if (!handover) return ticket.createdAt;
  const taken = ticket.events.find(
    (event) => event.id > handover.id && (event.author !== 'agent' || asked.includes(event)),
  );
  return (taken ?? handover).createdAt;
}

function threadOf(asked: TicketEvent[], steps: TicketEvent[]): ThreadItem[] {
  const hidden = steps.slice(0, -STEPS_SHOWN);
  const earlier = hidden.at(-1);
  const items: ThreadItem[] = [
    ...asked.map((event): ThreadItem => ({ kind: 'asked', event })),
    ...steps.slice(-STEPS_SHOWN).map((event): ThreadItem => ({ kind: 'step', event })),
    ...(earlier ? [{ kind: 'earlier' as const, event: earlier, count: hidden.length }] : []),
  ];
  return items.sort((a, b) => a.event.id - b.event.id);
}

// The words of the agent that tell of this round: those it wrote before tell of the one it handed over.
export function wordsOfRound(said: AgentWords | null, progress: Progress): AgentWords | null {
  return said && Date.parse(said.at) >= Date.parse(progress.since) ? said : null;
}

// What the agent of the ticket is at, in a few words after the status. `session`: the one at work on the ticket,
// `tone`: what the last line of its ticker says, null until its transcript was read.
export function agentState(
  ticket: Pick<TicketDetail, 'status' | 'sessions'>,
  session: TicketSession | null,
  tone: TickerTone | null,
): { label: string; tone: Tone } {
  if (!session) return { label: NO_AGENT[ticket.status === 'todo' ? 'todo' : 'doing'], tone: 'muted' };
  if (!tone) return { label: 'an agent is on it', tone: 'muted' };
  if (tone === 'idle' && session.listening)
    return { label: 'the agent is idle, and hears your comments', tone: 'muted' };
  return STATES[tone];
}

const NO_AGENT = { todo: 'no agent took it yet', doing: 'no agent at work' };

const STATES: Record<TickerTone, { label: string; tone: Tone }> = {
  working: { label: 'the agent is working', tone: 'muted' },
  waiting: { label: 'the agent asks you in its terminal', tone: 'amber' },
  stalled: { label: 'the agent stopped on an API error', tone: 'red' },
  background: { label: 'the agent waits on a command it left running', tone: 'muted' },
  idle: { label: 'the agent is idle', tone: 'muted' },
};
