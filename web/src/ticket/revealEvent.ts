import { eventRef } from '../../../src/core/event-refs';

// Brings an event of the timeline on screen into view, and flashes it: where a link to it lands (eventAddress.ts).

export const TICKET_HEADER_ID = 'ticket-header'; // sticky: it covers the top of the window

const GAP_PX = 16; // under the header, for an entry too tall to be centred
const FLASH_MS = 2600;
const HELD = 0.35; // of the flash
const SETTLE_MS = 3000;
const OWNER_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

let release = (): void => undefined; // lets go of the event being kept in place

// False when the event is not on screen.
export function revealEvent(id: number, { glide }: { glide: boolean }): boolean {
  const entry = document.getElementById(eventRef(id));
  if (!entry) return false;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  keepInPlace(entry, glide && !still ? 'smooth' : 'auto');
  flash(entry.querySelector('.content') ?? entry);
  return true;
}

// A page that just opened still grows above the entry (a banner, images loading) and would push it away: it is
// put back while the page settles, until the owner moves by himself.
function keepInPlace(entry: HTMLElement, behavior: ScrollBehavior): void {
  release();
  const place = (): void => window.scrollTo({ top: restingY(entry), behavior });
  const resized = new ResizeObserver(() => (entry.isConnected ? place() : release()));
  const timer = setTimeout(() => release(), SETTLE_MS);
  release = () => {
    resized.disconnect();
    clearTimeout(timer);
    for (const move of OWNER_MOVES) window.removeEventListener(move, release);
    release = () => undefined;
  };
  for (const move of OWNER_MOVES) window.addEventListener(move, release, { passive: true });
  resized.observe(document.body);
  place();
}

// In the middle of what the header, and the banner over the page if any, leave of the window, or from its top when it is taller than that.
function restingY(entry: HTMLElement): number {
  const banner = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--banner-height')) || 0;
  const covered = banner + (document.getElementById(TICKET_HEADER_ID)?.offsetHeight ?? 0);
  const box = entry.getBoundingClientRect();
  const spare = window.innerHeight - covered - box.height;
  return window.scrollY + box.top - covered - Math.max(GAP_PX, spare / 2);
}

// The glow of an entry that just came in: its light (TicketTimeline) holds while the page glides there, then fades.
function flash(element: Element): void {
  const lit = { opacity: 1 };
  element.animate([lit, { ...lit, offset: HELD, easing: 'ease-out' }, {}], {
    duration: FLASH_MS,
    pseudoElement: '::after',
  });
}
