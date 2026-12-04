import { onBeforeUnmount, onMounted, readonly, ref, watch } from 'vue';
import { isTyping } from '../composables/shortcuts';

// The ticket page follows its end once the owner is at its very bottom: whatever makes it taller (a new entry, the
// agent ticker growing, a block unfolding, the comment box) shows at once, the page stays at its bottom. The jump
// happens as the page is measured, before it is painted: no frame shows the comment box pushed down. A page that
// fits the window is at its end: it follows from the start, so an agent's ticker growing past the fold keeps the
// comment box in view.
//
// Only the owner lets go of it, taking the page up himself (wheel or trackpad, keys, a finger, the scrollbar). A page
// that moves by itself is put back at its end: a block that shrinks, then content that grows before the browser
// reports that scroll, would read as a move up. Back at the bottom, the page follows anew.
//
// It all starts once the page is whole (`whole`): a ticket whose timeline comes after its first screen would read
// as at its end before, and be followed down to it as the timeline comes.

const BOTTOM_WITHIN_PX = 2; // subpixel rounding
const NEAR_WITHIN_PX = 160; // the comment box shows: nothing left to go down to
const OWNER_MOVES = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
const OWNER_MOVE_MS = 1000; // from a move of the owner to the scroll it makes: a link to an entry glides up later

export function useFollowEnd(whole: () => boolean) {
  const near = ref(true);
  const following = ref(false);
  const resized = new ResizeObserver(onResize);
  let lastY = 0;
  let ownerMovedAt = -Infinity;

  function onOwnerMove(event: Event): void {
    if (!isTyping(event.target)) ownerMovedAt = performance.now(); // keys typed in a field move no page
  }

  function onScroll(): void {
    const up = window.scrollY < lastY;
    lastY = window.scrollY;
    if (distanceToEnd() <= BOTTOM_WITHIN_PX) following.value = true;
    else if (up && performance.now() - ownerMovedAt < OWNER_MOVE_MS) following.value = false;
    else if (following.value) toEnd(); // the page moved by itself
    near.value = distanceToEnd() < NEAR_WITHIN_PX;
  }

  function onResize(): void {
    if (following.value) toEnd();
    else if (distanceToEnd() <= BOTTOM_WITHIN_PX) following.value = true; // shrunk to fit, with no scroll to tell
    near.value = distanceToEnd() < NEAR_WITHIN_PX;
  }

  // Down to the end at once, however long the ticket, and following from there.
  function goToEnd(): void {
    ownerMovedAt = -Infinity; // the click or the key that asked for it takes nothing up
    following.value = true;
    toEnd();
  }

  let started = false;
  function start(): void {
    if (started) return;
    started = true;
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    for (const move of OWNER_MOVES) window.addEventListener(move, onOwnerMove, { capture: true, passive: true });
    resized.observe(document.body);
    onScroll();
  }

  onMounted(() => {
    if (whole()) start();
  });
  watch(
    whole,
    (ready) => {
      if (ready) start();
    },
    { flush: 'post' },
  );
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    for (const move of OWNER_MOVES) window.removeEventListener(move, onOwnerMove, { capture: true });
    resized.disconnect();
  });
  return { near: readonly(near), following: readonly(following), goToEnd };
}

function toEnd(): void {
  window.scrollTo({ top: endY(), behavior: 'instant' });
}

function endY(): number {
  const page = document.documentElement;
  return page.scrollHeight - page.clientHeight;
}

function distanceToEnd(): number {
  return endY() - window.scrollY;
}
