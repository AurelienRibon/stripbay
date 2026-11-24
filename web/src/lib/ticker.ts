import type { AgentStep, AgentStepKind, SessionActivity } from '../../../src/core/types';
import { duration, secondsAgo } from './time';

// The ticker at the bottom of a ticket's timeline: what the agent at work on it does now, under the steps before
// it. Rebuilt at each tick of a one-second clock, so its times move as they are read.
//
// Its turn over, commands it left running in the background are what goes on, not idle: work it waits on, a server.
//
// It follows the turns of the session. Woken up after a rest, it starts over: the steps of the turns before
// are gone, and it works since it woke up, not since its last tool. Resting, it keeps the steps of its last turn
// until anything else happens on the ticket. A message in the middle of a turn changes nothing.

// What the last line says the agent is at.
export type TickerTone = 'working' | 'waiting' | 'stalled' | 'background' | 'idle';

export type TickerIcon = AgentStepKind | 'waiting' | 'stalled' | 'listening' | 'idle';

export interface TickerLine {
  id: string; // a step keeps its line from running to done
  icon: TickerIcon;
  label: string;
  time: string; // "12s ago" for a step done, "for 34s" for what goes on now
  tone: TickerTone | null; // null for a step done
  failed: boolean; // a step done that ended on an error
}

// What Claude Code reports for a session working on a turn, and for one stopped on the owner.
const BUSY = 'busy';
const WAITING = 'waiting';
// Steps shown above the last line.
const PAST = 3;

// `messageAt`: when the last message of the timeline was written.
export function tickerLines(
  activity: SessionActivity,
  listening: boolean,
  messageAt: string,
  now: number,
): TickerLine[] {
  const { steps } = activity;
  const inTurn = activity.status === BUSY || activity.status === WAITING;
  const current = inTurn ? steps.findLast((step) => step.endedAt === null) : undefined;
  const from = Math.max(epoch(activity.turn.startedAt), inTurn ? 0 : restingFrom(activity, messageAt));
  // A command still running in the background is on the last line, not among the steps done.
  const background = new Set(activity.shells.map((shell) => shell.id));
  const past = steps
    .filter((step) => step !== current && !background.has(step.id) && epoch(step.at) >= from)
    .slice(-PAST);
  return [...past.map((step) => pastLine(step, now)), lastLine(activity, current, listening, now)];
}

// Resting, the steps of its last turn stay until anything happens on the ticket after it.
function restingFrom(activity: SessionActivity, messageAt: string): number {
  const restedAt = epoch(restStart(activity));
  return epoch(messageAt) > restedAt ? restedAt : 0;
}

function pastLine(step: AgentStep, now: number): TickerLine {
  const time = secondsAgo(now - Date.parse(step.endedAt ?? step.at));
  return { id: step.id, icon: step.kind, label: stepLabel(step), time, tone: null, failed: step.error };
}

// An API error stops the session whatever its status says; a step that runs keeps its line once done.
function lastLine(
  activity: SessionActivity,
  current: AgentStep | undefined,
  listening: boolean,
  now: number,
): TickerLine {
  const since = (iso: string | null): string => (iso ? `for ${duration(now - Date.parse(iso))}` : '');
  // A state with no step of its own starts at the end of the last step, or at the start of the turn if later.
  const turnAt = latest(lastStepEnd(activity), activity.turn.startedAt);
  if (activity.apiError) {
    return {
      id: 'stalled',
      icon: 'stalled',
      label: 'Stopped on an API error',
      time: since(activity.apiError.at),
      tone: 'stalled',
      failed: false,
    };
  }
  if (activity.status === WAITING) {
    const label = current ? `Waiting for you: ${current.label}` : 'Waiting for you';
    return {
      id: current?.id ?? 'waiting',
      icon: 'waiting',
      label,
      time: since(current?.at ?? turnAt),
      tone: 'waiting',
      failed: false,
    };
  }
  if (activity.status === BUSY && current) {
    return {
      id: current.id,
      icon: current.kind,
      label: stepLabel(current),
      time: since(current.at),
      tone: 'working',
      failed: false,
    };
  }
  // Between two tools the model writes: its thought, its answer or the input of the next tool.
  if (activity.status === BUSY) {
    return { id: 'working', icon: 'tool', label: 'Working', time: since(turnAt), tone: 'working', failed: false };
  }
  const [first] = activity.shells;
  if (first) {
    const label = `Background: ${activity.shells.map((shell) => shell.label).join(', ')}`;
    return { id: 'background', icon: 'command', label, time: since(first.at), tone: 'background', failed: false };
  }
  const label = listening ? 'Idle, listening for your comments' : 'Idle';
  return {
    id: 'idle',
    icon: listening ? 'listening' : 'idle',
    label,
    time: since(restStart(activity)),
    tone: 'idle',
    failed: false,
  };
}

function stepLabel(step: AgentStep): string {
  if (step.kind !== 'thought' || !step.endedAt) return step.label;
  return `Thought for ${duration(Date.parse(step.endedAt) - Date.parse(step.at))}`;
}

// A turn cut short tells no end: its last step ended about then.
function restStart(activity: SessionActivity): string | null {
  return latest(lastStepEnd(activity), activity.turn.endedAt);
}

function lastStepEnd({ steps }: SessionActivity): string | null {
  const step = steps.at(-1);
  return step ? (step.endedAt ?? step.at) : null;
}

function latest(a: string | null, b: string | null): string | null {
  return epoch(a) >= epoch(b) ? a : b;
}

// Zero for a time missing or unreadable: it starts nothing.
function epoch(iso: string | null | undefined): number {
  return Date.parse(iso ?? '') || 0;
}
