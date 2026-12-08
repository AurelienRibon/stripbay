import { parseStatusChange } from '../../../src/core/status-rules';
import type { ActivityItem } from '../../../src/core/types';
import { STATUS_META } from './meta';

// What the agents and Stripbay journaled, system lines aside: the owner knows what he wrote himself.
export function isJournaled(item: ActivityItem): boolean {
  return item.kind !== 'system' && item.author !== 'user';
}

// A move of the owner (GET /api/moves) in a few words: "Approved", "Moved to Doing", "Launched an agent".
export function moveLabel(move: ActivityItem): string {
  const change = parseStatusChange(move.title);
  if (change?.to === 'done') return change.prsLeftOpen ? 'Closed, PR left open' : 'Approved';
  if (change?.approved) return 'Approved, sent back';
  if (change) return `Moved to ${STATUS_META[change.to].label}`;
  if (move.title.startsWith('Agent launched')) return 'Launched an agent';
  if (move.title.startsWith('Agent resumed')) return 'Resumed its agent';
  return move.title;
}
