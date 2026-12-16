import { z } from 'zod';
import { evaluate, type HeadlessPage } from './page';

// The box of an element over the whole clip (it may move or grow), in CSS pixels of the viewport.
export type ElementBox = z.infer<typeof ElementBoxSchema>;

const ElementBoxSchema = z.object({
  left: z.number(),
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
});

// Takes the running animations of the page out of real time (CSS animations and transitions, Web Animations) to
// play them by hand: each from its start, at the time of the clip it shows up at. Those not running (finished,
// paused by the page) stay as they are. Motion driven by timers or requestAnimationFrame keeps real time.
// An animation played past its end is finished for real, then left as it is: paused, it would never resolve its
// finished promise, and what the page chains after it (a page transition navigates once the old page has gone)
// would never come.
//
// Chrome draws a frame only while something runs, and a seek of a paused animation is not enough: a capture
// would wait for that frame forever. So one animation keeps running, on a pixel too faint to change any color
// (Chrome does not run the animations of what cannot be seen: off screen, hidden, transparent). An element of its
// own kind, styled !important, so that no rule of the page hides it.
const KEEPER_STYLE = [
  'display: block',
  'position: fixed',
  'left: 0',
  'top: 0',
  'z-index: 2147483647',
  'width: 1px',
  'height: 1px',
  'margin: 0',
  'background: #000',
  'visibility: visible',
  'pointer-events: none',
]
  .map((rule) => `${rule} !important`)
  .join('; ');

const PLAYER = `window.__stripbayClip = (() => {
  const keeper = document.createElement('stripbay-clip-keeper');
  keeper.style.cssText = ${JSON.stringify(KEEPER_STYLE)};
  document.documentElement.append(keeper);
  const keep = keeper.animate([{ opacity: 0.001 }, { opacity: 0.0015 }], { duration: 1000, iterations: Infinity });
  const starts = new Map([[keep, null]]); // animation: time of the clip it started at, null when left as it is
  let shown = 0; // time of the clip on screen
  // What the page starts between two seeks is held at the time on screen before it paints: played in real time until
  // the next seek, it would show a few frames ahead, then jump back to its start.
  requestAnimationFrame(function hold() {
    place(shown);
    requestAnimationFrame(hold);
  });
  function seek(time) {
    shown = time;
    for (const animation of place(time)) {
      if (pastEnd(animation)) animation.finish();
    }
  }
  // Puts each animation played by hand at a time of the clip, and returns them. None is finished: a measure goes
  // back and forth, and leaves each where it found it. The page no longer lists one held past its end (no fill), the
  // map still does. One no longer paused was taken back (cancelled, finished, played again): it is seen anew.
  function place(time) {
    const placed = [];
    for (const animation of new Set([...starts.keys(), ...document.getAnimations()])) {
      if (starts.get(animation) != null && animation.playState !== 'paused') starts.delete(animation);
      if (!starts.has(animation)) {
        const running = animation.playState === 'running';
        if (running) animation.pause();
        starts.set(animation, running ? time : null);
      }
      const start = starts.get(animation);
      if (start === null) continue;
      animation.currentTime = time - start;
      placed.push(animation);
    }
    return placed;
  }
  function pastEnd(animation) {
    const end = animation.effect?.getComputedTiming().endTime;
    return Number.isFinite(end) && animation.currentTime >= end;
  }
  function measure(selector, times) {
    const element = document.querySelector(selector);
    if (!element) return null;
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const time of times) {
      place(time);
      const box = element.getBoundingClientRect();
      left = Math.min(left, box.left);
      top = Math.min(top, box.top);
      right = Math.max(right, box.right);
      bottom = Math.max(bottom, box.bottom);
    }
    place(times[0]);
    return { left, top, right, bottom };
  }
  return { seek, measure };
})();`;

export async function installPlayer(page: HeadlessPage): Promise<void> {
  await evaluate(page, PLAYER);
}

// Puts every animation at timeMs of the clip, and finishes those it takes past their end.
export async function seek(page: HeadlessPage, timeMs: number): Promise<void> {
  await evaluate(page, `window.__stripbayClip.seek(${timeMs})`);
}

// null when no element matches the selector.
export async function measure(page: HeadlessPage, selector: string, timesMs: number[]): Promise<ElementBox | null> {
  const script = `window.__stripbayClip.measure(${JSON.stringify(selector)}, ${JSON.stringify(timesMs)})`;
  return ElementBoxSchema.nullable().parse(await evaluate(page, script));
}
