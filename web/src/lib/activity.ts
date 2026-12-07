import type { ActivityItem } from '../../../src/core/types';

// What the agents and Docket journaled, system lines aside: the owner knows what he wrote himself.
export function isJournaled(item: ActivityItem): boolean {
  return item.kind !== 'system' && item.author !== 'user';
}
