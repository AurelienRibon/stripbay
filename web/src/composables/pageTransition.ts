import { nextTick, ref, watch, type Ref } from 'vue';
import type { RouteLocationNormalized, Router } from 'vue-router';
import { sleep } from '../lib/time';
import { pageReady } from './pageReady';

// Opening a ticket is one motion rather than a cut: the list fades out, the title the user clicked flies to its
// place at the top of the ticket, and the ticket rises in, already filled. Leaving it plays the way back, the
// title landing in its row when that row is in sight; the list itself only fades in, its rows may be moving.
// The browser animates still images of the screen (View Transitions, styled in page-transition.css): the pages
// are not laid out again meanwhile. Reduced motion, a browser without them or one that animated a swipe itself
// keeps the cut.
// A ticket coming in is captured light, for its motion to start sooner and play whole: its pictures show once it
// has landed (page-transition.css), and so does what lies below its first screen when it opens at its top
// (useLanded).
// While the new page gets ready, WebKit shows a still picture of the old one, and moves it with the window's
// scroll: the scroll of the navigation lands as the new page is captured (landScroll), not before.

type Kind = 'open' | 'close' | 'switch';

const TITLE = 'ticket-title'; // the ticket's title on its page wears the same name, in TicketView
const MAX_WAIT_MS = 600; // a navigation that never lands does not freeze the screen

let current: ViewTransition | null = null;
let ticketAtTop = false; // `current` brings a ticket in at its top
let swiped = false; // the browser animated the Back or Forward under way itself
let takeScroll: ((scroll: () => void) => void) | null = null; // a transition waits for the scroll of its navigation

export function installPageTransitions(router: Router): void {
  // A Back or Forward the browser animated itself (a swipe) keeps the cut, made at once: WebKit lifts its picture
  // of the page swiped to at its next paint, which must show that page already. Its navigate event comes before
  // the popstate the router goes by.
  window.navigation?.addEventListener('navigate', (event) => {
    swiped = event.hasUAVisualTransition;
    if (swiped) current?.skipTransition();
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

// The scroll a navigation ends with (router.ts): made at once, or by its page transition as the new page is captured.
// Made sooner, the still picture of the old page would jump, or leave the screen blank when a ticket opens far down
// on one of its events.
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
  await current?.finished.catch(() => undefined);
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
  const root = document.documentElement;
  const source = kind === 'open' ? titleLink(to) : null;
  let landing: HTMLElement | null = null;
  setTitle(source, true);
  root.dataset.pageTransition = kind;

  // Called once the old page is captured: the navigation goes on, and the new page is captured once it is whole.
  const transition = document.startViewTransition(async () => {
    setTitle(source, false);
    root.toggleAttribute('data-ticket-arriving', kind !== 'close');
    const landed = nextNavigation(router);
    const scrolled = nextScroll();
    proceed();
    const through = await Promise.race([landed, sleep(MAX_WAIT_MS).then(() => false)]);
    await nextTick();
    await pageReady();
    const scroll = through ? await Promise.race([scrolled.scroll, sleep(MAX_WAIT_MS).then(() => noScroll)]) : noScroll;
    scrolled.release();
    scroll(); // nothing is painted from here to the capture of the new page
    if (kind === 'close') setTitle((landing = titleLink(from)), true);
  });
  current = transition;
  ticketAtTop = kind !== 'close' && !to.hash && !traversal(to);
  transition.ready.then(scaleTitle, () => undefined); // skipped by the next navigation: nothing to report
  void transition.finished.finally(() => {
    setTitle(landing, false);
    if (current !== transition) return;
    current = null;
    ticketAtTop = false;
    delete root.dataset.pageTransition;
    delete root.dataset.ticketArriving;
  });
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
  return 'startViewTransition' in document && !matchMedia('(prefers-reduced-motion: reduce)').matches;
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

// The title link of a row keeps its painting to itself while it flies: the row's stretched link would spread its
// snapshot over the whole row, which WebKit draws off its place.
function setTitle(element: HTMLElement | null, on: boolean): void {
  if (on) {
    element?.style.setProperty('view-transition-name', TITLE);
    element?.style.setProperty('contain', 'paint');
  } else {
    element?.style.removeProperty('view-transition-name');
    element?.style.removeProperty('contain');
  }
}

// The title flies by its transform alone, scaled from its corner rather than resized: WebKit then plays it at the
// rate of the screen, where a resize repaints it at most 60 times a second. Its snapshots fill the width of their
// group either way, so the motion is the same. The curve of a CSS animation rides on its keyframes: it is kept.
function scaleTitle(): void {
  const group = document
    .getAnimations()
    .map((animation) => animation.effect)
    .find(isTitleGroup);
  const [from, to] = group?.getKeyframes() ?? [];
  if (!group || !from?.width || !to?.width) return; // a title on one page only fades, in place
  const scale = parseFloat(String(from.width)) / parseFloat(String(to.width));
  group.setKeyframes([
    { transform: `${from.transform} scale(${scale})`, easing: from.easing },
    { transform: `${to.transform} scale(1)` },
  ]);
}

function isTitleGroup(effect: AnimationEffect | null): effect is KeyframeEffect {
  return effect instanceof KeyframeEffect && effect.pseudoElement === `::view-transition-group(${TITLE})`;
}

function inSight(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight;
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
