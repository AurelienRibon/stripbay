import { evaluate } from '../../src/shot/page';
import type { Studio } from '../readme/studio';

// The time of a page, taken over for a film rendered frame by frame (camera.ts): its scripts and its animations see
// the time of the film, which moves on by one frame at once, however long the browser takes to paint and capture it.
// Every frame is then on time, and the film is as smooth as the page is.
//
// The page runs in real time until the clock stops: from then on, its time only moves when the film moves it.
// Its scripts read their time from Date, performance.now, timers and requestAnimationFrame, which the clock serves;
// its animations (CSS animations and transitions, and the Web Animations its scripts start) are paused as they start,
// and set to their time on each frame. Those that never end (a pulse) are set from the start of the film: they end
// a film as long as a whole number of their periods as they started it. The studio's keeper is left alone: it keeps
// Chrome drawing frames, and a capture waits for one (pointer.ts).

export interface Clock {
  now(): number; // in ms
  pass(ms: number): Promise<void>; // lets that much time go by
}

// The clock of a film being rendered: each frame is handed to `onFrame` once the page is at its time, to capture it.
export interface FilmClock extends Clock {
  onFrame: ((frame: number) => Promise<void>) | null;
}

export const REAL_CLOCK: Clock = { now: () => performance.now(), pass: (ms) => Bun.sleep(ms) };

export const KEEPER = 'studio-keeper'; // the id of the animation of the studio's keeper

// Stops the time of the page (PAGE_CLOCK, added to it before it loaded): from now on, it moves frame by frame.
export async function stopClock(studio: Studio, fps: number): Promise<FilmClock> {
  const start = Number(await evaluate(studio.page, 'window.__clock.stop()'));
  const frameMs = 1000 / fps;
  let frames = 0;
  const clock: FilmClock = {
    onFrame: null,
    now: () => frames * frameMs,
    async pass(ms) {
      const until = Math.round((clock.now() + ms) / frameMs);
      while (frames < until) {
        frames++;
        await evaluate(studio.page, `await window.__clock.to(${start + clock.now()})`);
        await clock.onFrame?.(frames);
      }
    },
  };
  return clock;
}

// Added to the page before its own scripts. Timers are kept in one list, by the time they are due: run by a timer of
// the browser while the clock runs, in order up to the time of each frame once it stopped, each one at its own time
// and in a task of its own, as the browser would.
export const PAGE_CLOCK = `(() => {
  const real = {
    now: performance.now.bind(performance),
    setTimeout: setTimeout.bind(window),
    clearTimeout: clearTimeout.bind(window),
    raf: requestAnimationFrame.bind(window),
    Date,
  };
  const toDate = real.Date.now() - real.now();
  let stopped = null; // the time of the page once the clock stopped
  let origin = 0; // when it stopped: the start of the film
  const now = () => stopped ?? real.now();

  const timers = new Map();
  let nextId = 1;
  let wake = null;
  const schedule = (handler, delay, args, every) => {
    const id = nextId++;
    const run = typeof handler === 'function' ? handler : new Function(String(handler));
    const wait = Math.max(stopped === null ? 0 : 1, Number(delay) || 0); // a timer set again at once still lets time go by
    timers.set(id, { id, due: now() + wait, run, args, every });
    arm();
    return id;
  };
  const due = () => [...timers.values()].sort((a, b) => a.due - b.due || a.id - b.id)[0];
  const fire = (timer) => {
    if (timer.every === null) timers.delete(timer.id);
    else timer.due += Math.max(1, timer.every);
    timer.run(...timer.args);
  };
  const arm = () => {
    real.clearTimeout(wake);
    const next = due();
    if (stopped === null && next) wake = real.setTimeout(pump, Math.max(0, next.due - real.now()));
  };
  const pump = () => {
    const next = due();
    if (stopped === null && next && next.due <= real.now()) fire(next);
    arm();
  };
  window.setTimeout = (handler, delay, ...args) => schedule(handler, delay, args, null);
  window.setInterval = (handler, delay, ...args) => schedule(handler, delay, args, Number(delay) || 0);
  window.clearTimeout = window.clearInterval = (id) => timers.delete(id);

  let frames = [];
  let asked = false; // a frame of the browser asked for, while the clock runs
  const flushFrames = () => {
    const due = frames;
    frames = [];
    for (const { run } of due) run(now());
  };
  const ask = () => {
    if (asked || stopped !== null) return;
    asked = true;
    real.raf(() => {
      asked = false;
      if (stopped !== null) return;
      flushFrames();
      if (frames.length) ask();
    });
  };
  window.requestAnimationFrame = (run) => {
    const id = nextId++;
    frames.push({ id, run });
    ask();
    return id;
  };
  window.cancelAnimationFrame = (id) => (frames = frames.filter((frame) => frame.id !== id));

  performance.now = now;
  function PageDate(...args) {
    if (!new.target) return new real.Date(now() + toDate).toString();
    return args.length ? new real.Date(...args) : new real.Date(now() + toDate);
  }
  PageDate.prototype = real.Date.prototype;
  PageDate.now = () => Math.floor(now() + toDate);
  PageDate.parse = real.Date.parse;
  PageDate.UTC = real.Date.UTC;
  window.Date = PageDate;

  const started = new Map(); // each animation the clock plays, and when it started
  // One that runs when the clock stops started that long ago. One that starts later starts on the frame it shows in:
  // the browser ran it in real time since, which is not the time of the page.
  const take = (animation, ran) => {
    if (animation.id === ${JSON.stringify(KEEPER)} || animation.playState !== 'running') return;
    started.set(animation, now() - (ran ? Number(animation.currentTime ?? 0) : 0));
    animation.pause();
  };
  // A script that times an animation itself does it on the clock of the timeline, which it takes for the one of
  // requestAnimationFrame, as the browser has it: both are the time of the page.
  const startTime = Object.getOwnPropertyDescriptor(Animation.prototype, 'startTime');
  Object.defineProperty(Animation.prototype, 'startTime', {
    configurable: true,
    get() {
      return started.get(this) ?? startTime.get.call(this);
    },
    set(time) {
      if (stopped === null || time === null) return startTime.set.call(this, time);
      started.set(this, time);
      this.pause();
    },
  });
  const timelineTime = Object.getOwnPropertyDescriptor(AnimationTimeline.prototype, 'currentTime');
  Object.defineProperty(AnimationTimeline.prototype, 'currentTime', {
    configurable: true,
    get() {
      return stopped ?? timelineTime.get.call(this);
    },
  });
  // Chrome takes a time within a microsecond of the end of an animation for its end: one paused there is over, gone
  // from the animations of the page, and its finished promise never settles. A frame that lands there finishes it.
  const AT_END_MS = 0.001;
  const setAnimations = () => {
    for (const animation of document.getAnimations()) {
      if (stopped !== null) take(animation, false);
      const start = started.get(animation);
      if (start === undefined) continue;
      const end = animation.effect.getComputedTiming().endTime;
      if (end === Infinity) animation.currentTime = now() - origin;
      else if (now() - start < end - AT_END_MS) animation.currentTime = now() - start;
      else {
        started.delete(animation);
        animation.finish();
      }
    }
  };
  const task = () => new Promise((resolve) => real.setTimeout(resolve, 0));

  window.__clock = {
    stop() {
      stopped = origin = real.now();
      real.clearTimeout(wake);
      for (const animation of document.getAnimations()) take(animation, true);
      setAnimations();
      return origin;
    },
    async to(time) {
      for (let timer = due(); timer && timer.due <= time; timer = due()) {
        stopped = Math.max(stopped, timer.due);
        fire(timer);
        await task();
      }
      stopped = time;
      flushFrames();
      await task();
      setAnimations();
    },
  };
})()`;
