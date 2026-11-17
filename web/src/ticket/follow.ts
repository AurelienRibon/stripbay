import { onBeforeUnmount, onMounted, readonly, ref } from 'vue';

// The ticket page follows its end once the owner scrolled down to the very bottom: whatever makes it taller (a new
// entry, a banner, a block unfolding, the comment box growing) glides into view, and the page stays at its bottom.
// Scrolling up even a little leaves it free, reaching the bottom again follows anew. A page too short to scroll
// follows nothing yet: an image loading as a ticket opens must not carry it away from its top.
//
// The page only ever glides down: any move up that does not land at the bottom is the owner's.

const BOTTOM_WITHIN_PX = 2; // subpixel rounding
const NEAR_WITHIN_PX = 160; // the comment box shows: nothing left to go down to

export function useFollowEnd() {
  const near = ref(true);
  const following = ref(false);
  const glide = useGlide();
  const resized = new ResizeObserver(onResize);
  let lastY = 0;

  function onScroll(): void {
    const left = distanceToEnd();
    if (left <= BOTTOM_WITHIN_PX && scrollable()) following.value = true;
    else if (window.scrollY < lastY && left > BOTTOM_WITHIN_PX) unfollow();
    lastY = window.scrollY;
    near.value = left < NEAR_WITHIN_PX;
  }

  function onResize(): void {
    near.value = distanceToEnd() < NEAR_WITHIN_PX;
    if (following.value) glide.start();
  }

  function unfollow(): void {
    following.value = false;
    glide.stop();
  }

  // Down to the end, and following from there.
  function goToEnd(): void {
    following.value = true;
    glide.start();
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
    glide.stop();
  });
  return { near: readonly(near), following: readonly(following), goToEnd };
}

const SMOOTH_S = 0.14; // about the time the glide takes to cover most of the way
const MAX_STEP_S = 0.05; // a frame late after a stall does not jump

// Eases the page down to its end, frame by frame, toward an end that may move on the way: a critically damped
// spring, so a page that grows again mid-glide bends the motion rather than restarting it. It never overshoots.
function useGlide() {
  let frame = 0;
  let y = 0;
  let velocity = 0;
  let last = 0;

  function start(): void {
    if (frame) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.scrollTo(0, endY());
      return;
    }
    y = window.scrollY;
    velocity = 0;
    last = performance.now();
    frame = requestAnimationFrame(step);
  }

  function step(now: number): void {
    const dt = Math.min(Math.max((now - last) / 1000, 0), MAX_STEP_S);
    const target = endY();
    last = now;
    y = Math.max(y, window.scrollY); // the owner or the browser took it further down meanwhile
    [y, velocity] = smoothDamp(y, target, velocity, dt);
    if (target - y < 0.5) {
      window.scrollTo(0, target);
      frame = 0;
      return;
    }
    window.scrollTo(0, y);
    frame = requestAnimationFrame(step);
  }

  function stop(): void {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  return { start, stop };
}

// One step of `dt` seconds of a critically damped spring pulling `from` to `to` (Unity's SmoothDamp, stable at
// any frame rate): the next position and velocity.
function smoothDamp(from: number, to: number, velocity: number, dt: number): [number, number] {
  const omega = 2 / SMOOTH_S;
  const x = omega * dt;
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = from - to;
  const pull = (velocity + omega * change) * dt;
  return [to + (change + pull) * decay, (velocity - omega * pull) * decay];
}

function endY(): number {
  const page = document.documentElement;
  return page.scrollHeight - page.clientHeight;
}

function distanceToEnd(): number {
  return endY() - window.scrollY;
}

function scrollable(): boolean {
  return endY() > BOTTOM_WITHIN_PX;
}
