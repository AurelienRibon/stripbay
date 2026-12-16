import { nextTick, ref, watch, type Ref } from 'vue';
import type { RouteLocationNormalized, Router } from 'vue-router';
import { sleep } from '../lib/time';
import { pageReady } from './pageReady';
import { liftTitle, type TitleFlight } from './titleFlight';

// Opening a ticket is one motion rather than a cut: the list fades out, the title the user clicked flies to its
// place at the top of the ticket, and the ticket rises in, already filled. Leaving it plays the way back, the
// title landing in its row when that row is in sight; the list itself only fades in, its rows may be moving.
// The page goes before the navigation does, and the next one comes once it is whole, the title waiting where it was
// meanwhile (titleFlight.ts). The sidebar stays put. Reduced motion, a hidden page, or a Back or Forward the browser
// animated itself (a swipe), keeps the cut.
// Not View Transitions: WebKit keeps each picture of the screen they take, two of the whole window per navigation,
// until the page reloads. That is gigabytes in a day.
// A ticket coming in at its top shows its pictures (page-transition.css), and what lies below its first screen
// (useLanded), once it has landed: its motion starts sooner and plays whole.

type Kind = 'open' | 'close' | 'switch';

interface Motion {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
}

const MAX_WAIT_MS = 600; // a navigation that never lands does not freeze the screen
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)'; // --ease-out
const GONE: Keyframe = { opacity: 0 };
const SHOWN: Keyframe = { opacity: 1 };
// How the page goes, then how the next one comes, `delay` ms after the first one has gone.
const MOTIONS: Record<Kind, { out: Motion; in: Motion }> = {
  open: {
    out: { keyframes: [SHOWN, GONE], options: { duration: 90, easing: 'linear' } },
    in: {
      keyframes: [
        { opacity: 0, transform: 'translateY(14px)' },
        { opacity: 1, transform: 'none' },
      ],
      options: { duration: 280, delay: 30, easing: EASE_OUT },
    },
  },
  close: {
    out: {
      keyframes: [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(8px)' },
      ],
      options: { duration: 120, easing: 'ease-in' },
    },
    in: { keyframes: [GONE, SHOWN], options: { duration: 240, easing: 'ease-out' } },
  },
  switch: {
    out: { keyframes: [SHOWN, GONE], options: { duration: 90, easing: 'linear' } },
    in: { keyframes: [GONE, SHOWN], options: { duration: 220, easing: 'ease-out' } },
  },
};

let current: PageTransition | null = null;
let ticketAtTop = false; // `current` brings a ticket in at its top
let swiped = false; // the browser animated the Back or Forward under way itself
let takeScroll: ((scroll: () => void) => void) | null = null; // a transition waits for the scroll of its navigation

export function installPageTransitions(router: Router): void {
  // A Back or Forward the browser animated itself (a swipe) keeps the cut, made at once: WebKit lifts its picture
  // of the page swiped to at its next paint, which must show that page already. Its navigate event comes before
  // the popstate the router goes by.
  window.navigation?.addEventListener('navigate', (event) => {
    swiped = event.hasUAVisualTransition;
    if (swiped) current?.finish();
  });
  // A hidden page plays no animation: what was under way ends at once, rather than hold the navigation back.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) current?.finish();
  });
  router.beforeResolve((to, from) => {
    const kind = swiped ? null : kindOf(to, from);
    swiped = false;
    if (kind) return new Promise<void>((proceed) => play(router, kind, to, from, proceed));
  });
}

// The Back or Forward under way is one the browser animates itself: the page it goes to shows at once, it waits for
// nothing.
export function swiping(): boolean {
  return swiped;
}

// The scroll a navigation ends with (router.ts): made at once, or by its page transition as the new page comes in.
// Made sooner, the new page would show at its top first.
export function landScroll(scroll: () => void): void {
  if (takeScroll) takeScroll(scroll);
  else scroll();
}

// A page transition is under way: the page comes in or goes as a whole, nothing in it plays a motion of its own.
export function pageTransitionPlaying(): boolean {
  return current !== null;
}

// Resolves once the page transition under way, if any, is over: what a navigation starts plays after it.
export async function transitionEnd(): Promise<void> {
  await current?.finished;
}

// False until the ticket has landed, when a page transition brings it in at its top from a link: what lies below
// its first screen waits for that rather than hold up the motion. True at once otherwise: a ticket opened on one
// of its events, or back where it was left, needs its whole page to scroll there. `ticket` is its id.
export function useLanded(ticket: () => string): Readonly<Ref<boolean>> {
  const landed = ref(true);
  watch(
    ticket,
    (id) => {
      landed.value = !ticketAtTop;
      if (landed.value) return;
      void transitionEnd().then(() => {
        if (ticket() === id) landed.value = true;
      });
    },
    { immediate: true },
  );
  return landed;
}

function play(
  router: Router,
  kind: Kind,
  to: RouteLocationNormalized,
  from: RouteLocationNormalized,
  proceed: () => void,
): void {
  current?.finish();
  const page = document.querySelector('main');
  if (!page) return proceed();
  const transition = new PageTransition();
  current = transition;
  ticketAtTop = kind !== 'close' && !to.hash && !traversal(to);
  void run(transition, page, router, kind, to, from, proceed).finally(() => transition.finish());
}

// The page goes, the navigation goes through once it has, and the new page comes once it is whole and scrolled
// where it lands.
async function run(
  transition: PageTransition,
  page: HTMLElement,
  router: Router,
  kind: Kind,
  to: RouteLocationNormalized,
  from: RouteLocationNormalized,
  proceed: () => void,
): Promise<void> {
  const motion = MOTIONS[kind];
  const source = kind === 'open' ? titleLink(to) : kind === 'close' ? pageTitle() : null;
  const flight = source ? transition.lift(source) : null;
  const going = transition.animate(page, motion.out.keyframes, { ...motion.out.options, fill: 'forwards' });
  const gone = await played(going);
  if (!gone) return proceed(); // a newer navigation, or a swipe, took over: this one is cancelled

  document.documentElement.toggleAttribute('data-ticket-arriving', kind !== 'close');
  const landed = nextNavigation(router);
  const scrolled = nextScroll();
  proceed();
  const through = await Promise.race([landed, sleep(MAX_WAIT_MS).then(() => false)]);
  await nextTick();
  await pageReady();
  const scroll = through ? await Promise.race([scrolled.scroll, sleep(MAX_WAIT_MS).then(() => noScroll)]) : noScroll;
  scrolled.release();
  if (current !== transition) return;

  // From here to the first frame of the new page, nothing is painted: the title lands where the page rests.
  scroll();
  going.cancel();
  const target = kind === 'open' ? pageTitle() : titleLink(from);
  const landing = flight && (target ? flight.landOn(target) : flight.goWith(motion.out.keyframes, motion.out.options));
  const coming = transition.animate(page, motion.in.keyframes, { ...motion.in.options, fill: 'backwards' });
  await Promise.all([played(coming), landing]);
}

// What a page transition leaves behind it, gone at its end or when the next one starts: its animations, its title
// in flight, the pictures it held back.
class PageTransition {
  readonly finished: Promise<void>;
  private end!: () => void;
  private animations: Animation[] = [];
  private flight: TitleFlight | null = null;

  constructor() {
    this.finished = new Promise((resolve) => (this.end = resolve));
  }

  animate(element: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation {
    const animation = element.animate(keyframes, options);
    this.animations.push(animation);
    return animation;
  }

  lift(title: HTMLElement): TitleFlight {
    this.flight = liftTitle(title);
    return this.flight;
  }

  finish(): void {
    for (const animation of this.animations) animation.cancel();
    this.flight?.remove();
    if (current === this) {
      current = null;
      ticketAtTop = false;
      delete document.documentElement.dataset.ticketArriving;
    }
    this.end();
  }
}

function kindOf(to: RouteLocationNormalized, from: RouteLocationNormalized): Kind | null {
  if (!from.matched.length || to.path === from.path || !animated()) return null;
  const into = to.name === 'ticket';
  const out = from.name === 'ticket';
  if (into && out) return 'switch';
  if (into) return 'open';
  return out ? 'close' : null;
}

function animated(): boolean {
  return !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Back or Forward: the browser is on the entry already, where a link still has the router push it.
function traversal(to: RouteLocationNormalized): boolean {
  return window.history.state?.current === to.fullPath;
}

// The title link of a route's ticket in a list on screen: the focused one (clicked, or reached with j/k), else
// the first in sight. Rows in flight are copies, left aside.
function titleLink(route: RouteLocationNormalized): HTMLElement | null {
  const href = `/t/${CSS.escape(String(route.params.ticketId))}`;
  const links = [...document.querySelectorAll<HTMLElement>(`main [data-nav][href="${href}" i]`)].filter(
    (link) => !link.closest('[data-flyer]') && inSight(link),
  );
  return links.find((link) => link === document.activeElement) ?? links[0] ?? null;
}

// The title at the top of the ticket on screen (InlineTitle.vue).
function pageTitle(): HTMLElement | null {
  return document.querySelector<HTMLElement>('main [data-page-title]');
}

function inSight(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight;
}

// True once it played to its end, false when it was cancelled.
function played(animation: Animation): Promise<boolean> {
  return animation.finished.then(
    () => true,
    () => false,
  );
}

// True once the next navigation has gone through, false when it was cancelled or failed: `afterEach` runs for those
// too.
function nextNavigation(router: Router): Promise<boolean> {
  return new Promise((resolve) => {
    const stop = router.afterEach((_to, _from, failure) => {
      stop();
      resolve(!failure);
    });
  });
}

// The scroll the router hands over for the navigation under way (landScroll). Released, the next one is made at once.
function nextScroll(): { scroll: Promise<() => void>; release: () => void } {
  let take!: (scroll: () => void) => void;
  const scroll = new Promise<() => void>((resolve) => (take = resolve));
  takeScroll = take;
  return {
    scroll,
    release: () => {
      if (takeScroll === take) takeScroll = null; // a later transition may wait for its own already
    },
  };
}

function noScroll(): void {}
