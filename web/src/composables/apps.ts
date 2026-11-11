import { computed } from 'vue';
import type { AppWithCounts } from '../../../src/core/types';
import { fetchApps } from '../lib/api';
import { useResource } from './resource';

// One shared, live list of apps: the sidebar and every view read it.
export const apps = useResource(fetchApps);

export const appsByKey = computed(() => new Map((apps.data.value ?? []).map((app) => [app.key, app])));

export function openCount(app: AppWithCounts): number {
  const { backlog, todo, doing, blocked, review } = app.counts;
  return backlog + todo + doing + blocked + review;
}

export function needsYouCount(app: AppWithCounts): number {
  return app.counts.blocked + app.counts.review;
}
