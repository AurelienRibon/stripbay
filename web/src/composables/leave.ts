import { nextTick } from 'vue';
import { useRoute, useRouter, type RouteLocation, type RouteLocationNormalizedLoaded, type Router } from 'vue-router';
import { placedTicketOf, withoutPlace } from '../app/place';
import { transitionEnd } from './pageTransition';
import { visibleAppOfTicketId } from './privacy';

// How long an action that leaves the ticket waits once the list is back: long enough for the list to show the
// ticket where it was before it moves.
export const SETTLE_MS = 500;

// Whether a ticket is open: on its page, or in its place beside the list of its app.
export function ticketOpen(route: RouteLocationNormalizedLoaded): boolean {
  return route.name === 'ticket' || placedTicketOf(route) !== null;
}

// Leaves the open ticket for the page the user came from, or for its app's list when the ticket was
// opened directly (a link, a reload in a new tab). Resolves once that page is on screen. A ticket in its place
// beside a list leaves the place: the list is there.
export function useLeaveTicket(): () => Promise<void> {
  const route = useRoute();
  const router = useRouter();

  return async () => {
    if (placedTicketOf(route)) return void (await router.replace({ query: withoutPlace(route) }));
    if (route.name !== 'ticket') return;
    if (window.history.state?.back) await goBack(router);
    else await router.push(fallbackOf(String(route.params.ticketId)));
    await nextTick();
    await transitionEnd();
  };
}

// Takes the user to an app's list, to watch what happens to its tickets next: back in history when they came
// from it (the list keeps its scroll), else by opening it. Resolves once the list is on screen and has asked
// for its tickets.
export function useReturnToList(): (appKey: string) => Promise<void> {
  const route = useRoute();
  const router = useRouter();

  return async (appKey) => {
    const back: unknown = window.history.state?.back;
    if (isListOf(route, appKey)) await router.replace({ query: withoutPlace(route) });
    else if (typeof back === 'string' && isListOf(router.resolve(back), appKey)) await goBack(router);
    else await router.push(`/a/${appKey}`);
    await nextTick();
    await transitionEnd();
  };
}

function fallbackOf(ticketId: string): string {
  const app = visibleAppOfTicketId(ticketId);
  return app ? `/a/${app.key}` : '/';
}

function isListOf(route: RouteLocation | RouteLocationNormalizedLoaded, appKey: string): boolean {
  return route.name === 'app' && route.params.appKey === appKey;
}

// `router.back()` resolves to nothing: the navigation it starts ends at the next `afterEach`.
function goBack(router: Router): Promise<void> {
  return new Promise((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });
    router.back();
  });
}
