import { eventRef } from '../../../src/core/event-refs';
import type { EventBrief } from '../../../src/core/types';

// An event has a place of its own on the page of its ticket, /t/DOCK-160#e2838: its entry of the timeline
// carries the reference as its id.

export function eventLocation(event: Pick<EventBrief, 'id' | 'ticketId'>): { path: string; hash: string } {
  return { path: `/t/${event.ticketId}`, hash: `#${eventRef(event.id)}` };
}

// The event an address points to, null when it points to none.
export function eventOfHash(hash: string): number | null {
  const match = /^#e(\d+)$/.exec(hash);
  return match ? Number(match[1]) : null;
}
