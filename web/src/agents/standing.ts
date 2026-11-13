import type { Agent } from '../../../src/core/types';
import { liveStatus, type LiveStatus } from '../lib/live-status';
import type { Tone } from '../lib/meta';
import { AGENT_WORK, type Presence } from '../lib/presence';

// How an agent stands, for the Agents page: what it does, whether it hears the owner, and where that puts it on
// the page. The page reads top to bottom from what needs the owner to what is over.

// What a session does. `shell` (a turn over, a background command still running) reads as idle, and so does a
// status Claude Code may add later. stalled: its last turn ended on an API error, it does nothing since.
export type Activity = 'stalled' | 'needs-you' | 'working' | 'idle' | 'ended';

export const GROUPS = ['attention', 'working', 'idle', 'ended'] as const;
export type Group = (typeof GROUPS)[number];

export const GROUP_LABELS: Record<Group, string> = {
  attention: 'Need attention',
  working: 'Working',
  idle: 'Idle',
  ended: 'Ended',
};

// The color a row wears when it lands in a group.
export const GROUP_TONES: Record<Group, Tone> = {
  attention: 'amber',
  working: 'green',
  idle: 'neutral',
  ended: 'muted',
};

export interface Standing extends LiveStatus {
  activity: Activity;
  presence: Presence | 'neutral' | null; // for its dot: null once it ended, neutral when no ticket waits on it
  detail: string; // whether it hears the owner, or what is wrong with it; may be empty
  trouble: boolean; // the owner should look at it
  group: Group;
}

const ENDED: LiveStatus = { label: 'ended', hint: 'Not running anymore' };

export function standingOf(agent: Agent): Standing {
  const activity = activityOf(agent);
  const presence = presenceOf(agent, activity);
  const trouble = troubleOf(agent, activity, presence);
  return {
    ...(agent.live ? liveStatus(agent.live) : ENDED),
    activity,
    presence,
    detail: trouble ?? hearingText(presence),
    trouble: trouble !== null,
    group: activity === 'stalled' || activity === 'needs-you' || trouble !== null ? 'attention' : activity,
  };
}

// A place that does not change while an agent stays in its group: by app, the agents of no app last, then by
// name. Its last sign of life would shuffle the rows at every refresh.
export function compareAgents(a: Agent, b: Agent): number {
  const byApp = Number(a.app === null) - Number(b.app === null) || (a.app ?? '').localeCompare(b.app ?? '');
  return byApp || (a.name ?? '').localeCompare(b.name ?? '') || a.sessionId.localeCompare(b.sessionId);
}

function activityOf({ live }: Agent): Activity {
  if (!live) return 'ended';
  if (live.apiError) return 'stalled';
  if (live.status === 'waiting') return 'needs-you';
  return live.status === 'busy' ? 'working' : 'idle';
}

function presenceOf(agent: Agent, activity: Activity): Standing['presence'] {
  if (activity === 'ended') return null;
  if (activity === 'stalled' || activity === 'needs-you') return activity;
  const work = agent.tickets.filter((ticket) => AGENT_WORK.has(ticket.status));
  if (!work.length) return 'neutral';
  return work.some((ticket) => ticket.listening) ? 'listening' : 'deaf';
}

// Why the owner should look at it, null when all is well. An agent at work that does not listen is no trouble:
// it hears nothing before its turn ends anyway.
function troubleOf(agent: Agent, activity: Activity, presence: Standing['presence']): string | null {
  if (agent.live?.apiError) return agent.live.apiError.message;
  if (activity === 'needs-you') return 'a question or a permission prompt';
  if (activity === 'idle' && presence === 'deaf') return 'not listening: your comments wait';
  const held = agent.tickets.filter((ticket) => ticket.claimed).map((ticket) => ticket.id);
  if (activity === 'ended' && held.length) return `gone while it held ${held.join(', ')}`;
  return null;
}

function hearingText(presence: Standing['presence']): string {
  if (presence === 'listening') return 'listening to you';
  return presence === 'deaf' ? 'not listening' : '';
}
