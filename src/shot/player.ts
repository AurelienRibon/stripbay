import { z } from 'zod';
import { evaluate, type HeadlessPage } from './page';

// The box of an element over the whole clip (it may move or grow), in CSS pixels of the viewport, and how far the
// page is scrolled.
export type ElementBox = z.infer<typeof ElementBoxSchema>;

const ElementBoxSchema = z.object({
  left: z.number(),
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
  scrollX: z.number(),
  scrollY: z.number(),
});

// Takes the running animations of the page out of real time (CSS animations and transitions, Web Animations) to
// play them by hand: each from its start, at the time of the clip it shows up at. Those not running (finished,
// paused by the page) stay as they are. Motion driven by timers or requestAnimationFrame keeps real time.
const PLAYER = `window.__docketClip = (() => {
  const starts = new Map(); // animation: time of the clip it started at, null when left as it is
  function seek(time) {
    for (const animation of document.getAnimations()) {
      if (!starts.has(animation)) {
        const running = animation.playState === 'running';
        if (running) animation.pause();
        starts.set(animation, running ? time : null);
      }
      const start = starts.get(animation);
      if (start !== null) animation.currentTime = time - start;
    }
  }
  function measure(selector, times) {
    const element = document.querySelector(selector);
    if (!element) return null;
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const time of times) {
      seek(time);
      const box = element.getBoundingClientRect();
      left = Math.min(left, box.left);
      top = Math.min(top, box.top);
      right = Math.max(right, box.right);
      bottom = Math.max(bottom, box.bottom);
    }
    seek(times[0]);
    return { left, top, right, bottom, scrollX, scrollY };
  }
  return { seek, measure };
})();`;

export async function installPlayer(page: HeadlessPage): Promise<void> {
  await evaluate(page, PLAYER);
}

// Puts every animation at timeMs of the clip.
export async function seek(page: HeadlessPage, timeMs: number): Promise<void> {
  await evaluate(page, `window.__docketClip.seek(${timeMs})`);
}

// null when no element matches the selector.
export async function measure(page: HeadlessPage, selector: string, timesMs: number[]): Promise<ElementBox | null> {
  const script = `window.__docketClip.measure(${JSON.stringify(selector)}, ${JSON.stringify(timesMs)})`;
  return ElementBoxSchema.nullable().parse(await evaluate(page, script));
}
