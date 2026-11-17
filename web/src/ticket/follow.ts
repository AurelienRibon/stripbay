import { onBeforeUnmount, onMounted, readonly, ref } from 'vue';

// The ticket page follows its end once the owner scrolled down to the very bottom: whatever makes it taller (a new
// entry, a banner, a block unfolding, the comment box growing) shows at once, the page stays at its bottom.
// Scrolling up even a little leaves it free, reaching the bottom again follows anew. A page that fits the window is
// at its end: it follows from the start, so an agent's ticker growing past the fold keeps the comment box in view.
//
// The jump happens as the page is measured, before it is painted: no frame shows the comment box pushed down.
// The page is only ever taken down: any move up that does not land at the bottom is the owner's.

const BOTTOM_WITHIN_PX = 2; // subpixel rounding
const NEAR_WITHIN_PX = 160; // the comment box shows: nothing left to go down to

export function useFollowEnd() {
  const near = ref(true);
  const following = ref(false);
  const resized = new ResizeObserver(onResize);
  let lastY = 0;
  let gliding = false; // on its way down from goToEnd, until it reaches the end or the owner scrolls up

  function onScroll(): void {
    const left = distanceToEnd();
    if (left <= BOTTOM_WITHIN_PX) [following.value, gliding] = [true, false];
    else if (window.scrollY < lastY) [following.value, gliding] = [false, false];
    lastY = window.scrollY;
    near.value = left < NEAR_WITHIN_PX;
  }

  function onResize(): void {
    if (following.value) window.scrollTo({ top: endY(), behavior: gliding ? glide() : 'auto' });
    else if (distanceToEnd() <= BOTTOM_WITHIN_PX) following.value = true; // shrunk to fit, with no scroll to tell
    near.value = distanceToEnd() < NEAR_WITHIN_PX;
  }

  // Down to the end, and following from there.
  function goToEnd(): void {
    following.value = true;
    gliding = distanceToEnd() > BOTTOM_WITHIN_PX;
    window.scrollTo({ top: endY(), behavior: glide() });
  }

  onMounted(() => {
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    resized.observe(document.body);
    onScroll();
  });
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    resized.disconnect();
  });
  return { near: readonly(near), following: readonly(following), goToEnd };
}

// What grows the page on the way down moves the glide's target instead of cutting it short.
function glide(): ScrollBehavior {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

function endY(): number {
  const page = document.documentElement;
  return page.scrollHeight - page.clientHeight;
}

function distanceToEnd(): number {
  return endY() - window.scrollY;
}
