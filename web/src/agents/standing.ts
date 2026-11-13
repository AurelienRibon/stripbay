import type { Agent } from '../../../src/core/types';
import { AGENT_WORK, type Presence } from '../lib/presence';

// How an agent stands, for the Agents page: what it does, whether it hears the owner, and where that puts it on
// the page. The page reads top to bottom from what needs the owner to what is over.

// What a session does. `shell` (a turn over, a background command still running) reads as idle.
export type Activity = 'working' | 'needs-you' | 'idle' | 'ended';

export const GROUPS = ['attention', 'working', 'idle', 'ended'] as const;
export type Group = (typeof GROUPS)[number];

export const GROUP_LABELS: Record<Group, string> = {
  attention: 'Need attention',
  working: 'Working',
  idle: 'Idle',
  ended: 'Ended',
};

export interface Standing {
  activity: Activity;
  label: string; // the activity in a word or two
  hint: string;
  presence: Presence | 'neutral' | null; // for its dot: null once it ended, neutral when no ticket waits on it
  detail: string; // whether it hears the owner, or what is wrong with it; may be empty
  trouble: boolean; // the owner should look at it
  group: Group;
}

const ACTIVITIES: ReadonlyMap<string, Activity> = new Map([
  ['busy', 'working'],
  ['waiting', 'needs-you'],
  ['shell', 'idle'],
  ['idle', 'idle'],
]);

const ACTIVITY_TEXT: Record<Activity, Pick<Standing, 'label' | 'hint'>> = {
  working: { label: 'working', hint: 'Working on a turn' },
  'needs-you': { label: 'needs you', hint: 'Waiting for you: a question or a permission prompt' },
  idle: { label: 'idle', hint: 'Done with its turn, waiting for a prompt or for news of its tickets' },
  ended: { label: 'ended', hint: 'Not running anymore' },
};

export function standingOf(agent: Agent): Standing {
  const activity = activityOf(agent);
  const presence = presenceOf(agent, activity);
  const trouble = troubleOf(agent, activity, presence);
  return {
    activity,
    ...activityText(agent, activity),
    presence,
    detail: trouble ?? hearingText(presence),
    trouble: trouble !== null,
    group: trouble === null && activity !== 'needs-you' ? activity : 'attention',
  };
}

function activityOf(agent: Agent): Activity {
  if (!agent.live) return 'ended';
  return ACTIVITIES.get(agent.live.status) ?? 'idle';
}

// A status Claude Code may add later shows as it names it.
function activityText(agent: Agent, activity: Activity): Pick<Standing, 'label' | 'hint'> {
  const status = agent.live?.status;
  if (status === undefined || ACTIVITIES.has(status)) return ACTIVITY_TEXT[activity];
  return { label: status, hint: `Claude Code reports "${status}"` };
}

function presenceOf(agent: Agent, activity: Activity): Standing['presence'] {
  if (activity === 'ended') return null;
  if (activity === 'needs-you') return 'needs-you';
  const work = agent.tickets.filter((ticket) => AGENT_WORK.has(ticket.status));
  if (!work.length) return 'neutral';
  return work.some((ticket) => ticket.listening) ? 'listening' : 'deaf';
}

// An agent at work that does not listen is no trouble: it hears nothing before its turn ends anyway.
function troubleOf(agent: Agent, activity: Activity, presence: Standing['presence']): string | null {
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
