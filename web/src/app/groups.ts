import type { App, TicketStatus, TicketSummary } from '../../../src/core/types';
import { STATUSES, type Tone } from '../lib/meta';
import { awaitingMerge, ticketMergeProgress } from '../lib/prs';
import type { Move } from './placement';

// The sections of an app's ticket list: what the owner set aside as waiting on someone else at the top, in sight,
// then what needs him (work to review, then work stuck on him), the approved work Stripbay is still merging, the
// work to do, what starts by itself later under it, closed work folded at the bottom.

export type GroupKey =
  'waiting' | 'review' | 'blocked' | 'merging' | 'doing' | 'todo' | 'scheduled' | 'backlog' | 'closed';

// merging: approved tickets whose pull requests Stripbay has not merged yet. waiting: tickets in review or blocked
// that wait on someone else. scheduled: tickets to do whose agent starts by itself at a set time.
export type GroupIcon = TicketStatus | 'merging' | 'waiting' | 'scheduled';

// How a group sorts its tickets: by priority as the API sends them, the last updated first, the most recently closed
// first, or the soonest start first. The groups that wait on a decision go by update, so what sat there untouched
// for days sinks to their bottom; the work to do keeps the priority `stripbay next` takes it by.
export type GroupOrder = 'priority' | 'updated' | 'closed' | 'start';

export interface Group {
  key: GroupKey;
  label: string;
  icon: GroupIcon;
  tone: Tone; // the tint of a ticket on its way into the group
  order?: GroupOrder; // priority when absent
  collapsible?: boolean;
}

// Keyed by the union, so the compiler checks that every group has an entry. Key order is the display order.
export const GROUP_BY_KEY: Record<GroupKey, Group> = {
  waiting: { key: 'waiting', label: 'Waiting on others', icon: 'waiting', tone: 'teal', order: 'updated' },
  review: { key: 'review', label: 'In review', icon: 'review', tone: 'violet', order: 'updated' },
  blocked: { key: 'blocked', label: 'Blocked', icon: 'blocked', tone: 'amber', order: 'updated' },
  merging: { key: 'merging', label: 'Merging', icon: 'merging', tone: 'violet', order: 'closed' },
  doing: { key: 'doing', label: 'Doing', icon: 'doing', tone: 'green' },
  todo: { key: 'todo', label: 'Todo', icon: 'todo', tone: 'blue' },
  scheduled: { key: 'scheduled', label: 'Scheduled', icon: 'scheduled', tone: 'blue', order: 'start' },
  backlog: { key: 'backlog', label: 'Backlog', icon: 'backlog', tone: 'muted' },
  closed: { key: 'closed', label: 'Closed', icon: 'done', tone: 'green', order: 'closed', collapsible: true },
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
// follows up on stays in Doing, its row telling the merge. A ticket waiting on someone else keeps its status, and so
// does a scheduled one (only a ticket in todo has a start).
export function groupOf(ticket: TicketSummary, app: App | undefined): GroupKey {
  if (ticket.waiting) return 'waiting';
  if (ticket.startAt) return 'scheduled';
  const merging = ticket.status === 'done' && awaitingMerge(ticket, app).length > 0;
  return merging ? 'merging' : GROUP_OF_STATUS[ticket.status];
}

// The API sorts by priority, the most recent first; groups keep that order, by status first when a group has several.
export function inGroup(tickets: TicketSummary[], group: Group, app: App | undefined): TicketSummary[] {
  const members = tickets.filter((ticket) => groupOf(ticket, app) === group.key);
  if (group.order === 'updated') return members.sort((a, b) => lastUpdate(b).localeCompare(lastUpdate(a)));
  if (group.order === 'closed') return members.sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''));
  if (group.order === 'start') return members.sort((a, b) => (a.startAt ?? '').localeCompare(b.startAt ?? ''));
  const rank = (ticket: TicketSummary) => STATUSES.indexOf(ticket.status);
  return members.sort((a, b) => rank(a) - rank(b));
}

// The date a row of the list shows: when a ticket set aside started to wait, when the others last changed.
export function lastUpdate(ticket: TicketSummary): string {
  return ticket.waiting?.since ?? ticket.updatedAt;
}

// Stripbay merged the pull requests of an approved ticket: it says so in place before it leaves.
export function isMerge(move: Move<GroupKey>): boolean {
  return move.from.group === 'merging' && move.to.group === 'closed';
}

// An approved ticket whose merge someone has to unblock: a red CI, a conflict, a review asking for changes.
export function isStuck(ticket: TicketSummary, app: App | undefined): boolean {
  return ticketMergeProgress(ticket, app)?.tone === 'red';
}
