import { computed } from 'vue';
import type { App, AppWithCounts, ListedApp } from '../../../src/core/types';
import { fetchApps } from '../lib/api';
import { useResource } from './resource';

// One shared, live list of apps: the sidebar and every view read it.
export const apps = useResource(fetchApps);

export const appsByKey = computed(() => new Map((apps.data.value ?? []).map((app) => [app.key, app])));

// The app of a ticket id, by its prefix: known even when the ticket itself is not loaded.
export function appOfTicketId(ticketId: string): ListedApp | undefined {
  const prefix = ticketId.slice(0, ticketId.lastIndexOf('-')).toUpperCase();
  return apps.data.value?.find((app) => app.prefix === prefix);
}

// The color an app gave one of its tags, undefined when either is unknown.
export function tagColor(app: App | undefined, name: string): string | undefined {
  return app?.tags.find((tag) => tag.name === name)?.color;
}

export function openCount(app: AppWithCounts): number {
  const { backlog, todo, doing, blocked, review } = app.counts;
  return backlog + todo + doing + blocked + review;
}

export function ticketCount(app: AppWithCounts): number {
  return Object.values(app.counts).reduce((total, count) => total + count, 0);
}

// Work stuck on the owner, plus finished work to review. What he set aside as waiting on someone else is neither.
export function needsYouCount(app: AppWithCounts): number {
  return stuckCount(app) + reviewCount(app);
}

// Questions, requests, and approved tickets whose pull request could not be merged, nobody fixing it.
export function stuckCount(app: AppWithCounts): number {
  return app.counts.blocked - app.waiting.blocked + app.requests + app.unmerged;
}

// Finished work to review.
export function reviewCount(app: AppWithCounts): number {
  return app.counts.review - app.waiting.review;
}

// Tickets in review or blocked set aside as waiting on someone else.
export function waitingCount(app: AppWithCounts): number {
  return app.waiting.review + app.waiting.blocked;
}
