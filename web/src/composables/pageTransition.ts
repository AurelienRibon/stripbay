import { nextTick } from 'vue';
import type { RouteLocationNormalized, Router } from 'vue-router';
import { sleep } from '../lib/time';
import { pageReady } from './pageReady';

// Opening a ticket is one motion rather than a cut: the list fades out, the title the user clicked flies to its
// place at the top of the ticket, and the ticket rises in, already filled. Leaving it plays the way back, the
// title landing in its row when that row is in sight; the list itself only fades in, its rows may be moving.
// The browser animates still images of the screen (View Transitions, styled in page-transition.css): the pages
// are not laid out again meanwhile. Reduced motion, a browser without them or one that animated a swipe itself
// keeps the cut.

type Kind = 'open' | 'close' | 'switch';

const TITLE = 'ticket-title'; // the ticket's title on its page wears the same name, in TicketView
const MAX_WAIT_MS = 600; // a navigation that never lands does not freeze the screen

let current: ViewTransition | null = null;
let swiped = false; // the browser already animated this Back or Forward

export function installPageTransitions(router: Router): void {
  window.addEventListener('popstate', (event) => (swiped = event.hasUAVisualTransition));
  router.beforeResolve((to, from) => {
    const kind = kindOf(to, from);
    swiped = false;
    if (kind) return new Promise<void>((proceed) => play(router, kind, to, from, proceed));
  });
}

// Resolves once the page transition under way, if any, is over: what a navigation starts plays after it.
export async function transitionEnd(): Promise<void> {
  await current?.finished.catch(() => undefined);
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
    const landed = nextNavigation(router);
    proceed();
    await Promise.race([landed, sleep(MAX_WAIT_MS)]);
    await nextTick();
    await pageReady();
    await sleep(0); // the scroll restored on Back lands
    if (kind === 'close') setTitle((landing = titleLink(from)), true);
  });
  current = transition;
  transition.ready.catch(() => undefined); // skipped by the next navigation: nothing to report
  void transition.finished.finally(() => {
    setTitle(landing, false);
    if (current !== transition) return;
    current = null;
    delete root.dataset.pageTransition;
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
  return 'startViewTransition' in document && !swiped && !matchMedia('(prefers-reduced-motion: reduce)').matches;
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

function setTitle(element: HTMLElement | null, on: boolean): void {
  if (on) element?.style.setProperty('view-transition-name', TITLE);
  else element?.style.removeProperty('view-transition-name');
}

function inSight(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight;
}

// `afterEach` runs for every navigation, cancelled or failed ones too.
function nextNavigation(router: Router): Promise<void> {
  return new Promise((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });
  });
}
