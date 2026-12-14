import type { App, TicketStatus, TicketSummary } from '../../../src/core/types';
import { STATUSES, type Tone } from '../lib/meta';
import { awaitingMerge, ticketMergeProgress } from '../lib/prs';
import type { Move } from './placement';

// The sections of an app's ticket list: what the owner set aside as waiting on someone else at the top, in sight,
// then what needs him (work to review, then work stuck on him), the approved work Stripbay is still merging, closed
// work folded at the bottom.

export type GroupKey = 'waiting' | 'review' | 'blocked' | 'merging' | 'doing' | 'todo' | 'backlog' | 'closed';

// merging: approved tickets whose pull requests Stripbay has not merged yet. waiting: tickets in review or blocked
// that wait on someone else.
export type GroupIcon = TicketStatus | 'merging' | 'waiting';

export interface Group {
  key: GroupKey;
  label: string;
  icon: GroupIcon;
  tone: Tone; // the tint of a ticket on its way into the group
  closing?: boolean; // most recently closed first, rather than by priority
  collapsible?: boolean;
}

// Keyed by the union, so the compiler checks that every group has an entry. Key order is the display order.
export const GROUP_BY_KEY: Record<GroupKey, Group> = {
  waiting: { key: 'waiting', label: 'Waiting on others', icon: 'waiting', tone: 'teal' },
  review: { key: 'review', label: 'In review', icon: 'review', tone: 'violet' },
  blocked: { key: 'blocked', label: 'Blocked', icon: 'blocked', tone: 'amber' },
  merging: { key: 'merging', label: 'Merging', icon: 'merging', tone: 'violet', closing: true },
  doing: { key: 'doing', label: 'Doing', icon: 'doing', tone: 'green' },
  todo: { key: 'todo', label: 'Todo', icon: 'todo', tone: 'blue' },
  backlog: { key: 'backlog', label: 'Backlog', icon: 'backlog', tone: 'muted' },
  closed: { key: 'closed', label: 'Closed', icon: 'done', tone: 'green', closing: true, collapsible: true },
};

export const GROUPS: Group[] = Object.values(GROUP_BY_KEY);

const GROUP_OF_STATUS: Record<TicketStatus, GroupKey> = {
  review: 'review',
  blocked: 'blocked',
  doing: 'doing',
  todo: 'todo',
  backlog: 'backlog',
  done: 'closed',
  dropped: 'closed',
};

// An approved ticket is not finished while Stripbay still has one of its pull requests to merge. One its agent
// follows up on stays in Doing, its row telling the merge. A ticket waiting on someone else keeps its status.
export function groupOf(ticket: TicketSummary, app: App | undefined): GroupKey {
  if (ticket.waiting) return 'waiting';
  const merging = ticket.status === 'done' && awaitingMerge(ticket, app).length > 0;
  return merging ? 'merging' : GROUP_OF_STATUS[ticket.status];
}

// The API sorts by priority, the most recent first; groups keep that order, by status first when a group has several.
export function inGroup(tickets: TicketSummary[], group: Group, app: App | undefined): TicketSummary[] {
  const members = tickets.filter((ticket) => groupOf(ticket, app) === group.key);
  if (group.closing) return members.sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''));
  const rank = (ticket: TicketSummary) => STATUSES.indexOf(ticket.status);
  return members.sort((a, b) => rank(a) - rank(b));
}

// Stripbay merged the pull requests of an approved ticket: it says so in place before it leaves.
export function isMerge(move: Move<GroupKey>): boolean {
  return move.from.group === 'merging' && move.to.group === 'closed';
}

// An approved ticket whose merge someone has to unblock: a red CI, a conflict, a review asking for changes.
export function isStuck(ticket: TicketSummary, app: App | undefined): boolean {
  return ticketMergeProgress(ticket, app)?.tone === 'red';
}
