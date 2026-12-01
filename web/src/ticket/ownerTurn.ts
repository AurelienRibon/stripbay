import type { TicketStatus } from '../../../src/core/types';
import { TICKET_HEADER_ID } from './revealEvent';

// The ticket waits for the owner's words in its status banner (StatusBanner): an answer to the agent's question,
// or a verdict on its work. The comment box at the end of the timeline gives way to a button up there meanwhile.

export type OwnerTurn = 'answer' | 'review';

export const OWNER_TURN_ID = 'owner-turn'; // the banner holding the box

const GAP_PX = 16; // under the sticky header

export function ownerTurn(status: TicketStatus): OwnerTurn | null {
  if (status === 'blocked') return 'answer';
  return status === 'review' ? 'review' : null;
}

// Up to the banner, its box ready to type in.
export function goToOwnerTurn(): void {
  const banner = document.getElementById(OWNER_TURN_ID);
  if (!banner) return;
  const covered = document.getElementById(TICKET_HEADER_ID)?.offsetHeight ?? 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const top = window.scrollY + banner.getBoundingClientRect().top - covered - GAP_PX;
  window.scrollTo({ top, behavior: still ? 'auto' : 'smooth' });
  banner.querySelector('textarea')?.focus({ preventScroll: true });
}
