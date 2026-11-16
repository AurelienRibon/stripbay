import type { AgentStep, AgentStepKind, SessionActivity } from '../../../src/core/types';
import { duration, secondsAgo } from './time';

// The ticker at the bottom of a ticket's timeline: what the agent holding it does now, under the steps before
// it. Rebuilt at each tick of a one-second clock, so its times move as they are read.

// What the last line says the agent is at.
export type TickerTone = 'working' | 'waiting' | 'stalled' | 'idle';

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

export function tickerLines(activity: SessionActivity, listening: boolean, now: number): TickerLine[] {
  const { steps } = activity;
  const open = steps.findLast((step) => step.endedAt === null);
  const current = activity.status === BUSY || activity.status === WAITING ? open : undefined;
  const past = steps.filter((step) => step !== current).slice(-PAST);
  return [...past.map((step) => pastLine(step, now)), lastLine(activity, current, listening, now)];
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
  const since = (iso: string | undefined): string => (iso ? `for ${duration(now - Date.parse(iso))}` : '');
  const lastAt = activity.steps.at(-1)?.endedAt ?? activity.steps.at(-1)?.at;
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
      time: since(current?.at ?? lastAt),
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
    return { id: 'working', icon: 'tool', label: 'Working', time: since(lastAt), tone: 'working', failed: false };
  }
  const label = listening ? 'Idle, listening for your comments' : 'Idle';
  return {
    id: 'idle',
    icon: listening ? 'listening' : 'idle',
    label,
    time: since(lastAt),
    tone: 'idle',
    failed: false,
  };
}

function stepLabel(step: AgentStep): string {
  if (step.kind !== 'thought' || !step.endedAt) return step.label;
  return `Thought for ${duration(Date.parse(step.endedAt) - Date.parse(step.at))}`;
}
