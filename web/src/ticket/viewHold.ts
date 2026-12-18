import { watch, type WatchSource } from 'vue';

// From a component's setup: while what stands above `below` is scrolled past, out of the top of the window (or of
// `scroller`), what changes there when `source` does leaves the page as it is on screen. A banner at the top of a
// ticket turns into another at once there (fold.ts), and its room changes by hundreds of pixels: what is below would
// jump by as much. Browsers hold it by themselves (scroll anchoring), but WebKit, the engine of Stripbay.app, stops
// for good once a field of the page was typed in, the comment box as the search. So the page holds it itself: the
// room taken or given back above comes off the scroll, in the same frame. What the browser held already, nothing is
// left of it to hold.
// At the very end of the window, the page stays at its end instead, for follow.ts to follow what comes in there.
// `page` names what the page shows: another one is a new page, placed by the router, with nothing to hold.
export function useViewHold(
  page: () => unknown,
  below: () => HTMLElement | undefined,
  scroller: () => HTMLElement | undefined,
  source: WatchSource,
): void {
  let shown = page(); // what the page showed when it was last drawn
  let held: Held | null = null;
  watch(source, () => (held = page() === shown ? holdOf(below(), scroller()) : null), { flush: 'pre' });
  watch(
    source,
    () => {
      const before = held;
      held = null;
      shown = page();
      // Once what glides in this update has started: measured sooner, a page shortened at its end would scroll up
      // before the glide takes the room back (glideFrom).
      queueMicrotask(() => {
        const el = below();
        if (before && el) restore(el, before, scroller());
      });
    },
    { flush: 'post' },
  );
}

interface Held {
  top: number; // where `below` stood on screen
  atEnd: boolean; // the window was at its very end
}

// Null when what stands above `el` is in sight, where it moves rather than changes at once.
function holdOf(el: HTMLElement | undefined, scroller: HTMLElement | undefined): Held | null {
  const above = el?.previousElementSibling;
  if (!el || !above) return null;
  const sightTop = scroller ? scroller.getBoundingClientRect().top : 0;
  if (above.getBoundingClientRect().bottom > sightTop) return null;
  return { top: el.getBoundingClientRect().top, atEnd: !scroller && endY() - window.scrollY <= 2 };
}

function restore(el: HTMLElement, held: Held, scroller: HTMLElement | undefined): void {
  if (held.atEnd) return window.scrollTo({ top: endY(), behavior: 'instant' });
  const moved = el.getBoundingClientRect().top - held.top;
  if (Math.abs(moved) >= 0.5) (scroller ?? window).scrollBy({ top: moved, behavior: 'instant' });
}

function endY(): number {
  const page = document.documentElement;
  return page.scrollHeight - page.clientHeight;
}
