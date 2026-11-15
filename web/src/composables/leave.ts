import { nextTick } from 'vue';
import { useRoute, useRouter, type RouteLocation, type Router } from 'vue-router';
import { transitionEnd } from './pageTransition';
import { visibleAppOfTicketId } from './privacy';

// Leaves the open ticket for the page the user came from, or for its app's list when the ticket was
// opened directly (a link, a reload in a new tab). Resolves once that page is on screen.
export function useLeaveTicket(): () => Promise<void> {
  const route = useRoute();
  const router = useRouter();

  return async () => {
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
  const router = useRouter();

  return async (appKey) => {
    const back: unknown = window.history.state?.back;
    if (typeof back === 'string' && isListOf(router.resolve(back), appKey)) await goBack(router);
    else await router.push(`/a/${appKey}`);
    await nextTick();
    await transitionEnd();
  };
}

function fallbackOf(ticketId: string): string {
  const app = visibleAppOfTicketId(ticketId);
  return app ? `/a/${app.key}` : '/';
}

function isListOf(route: RouteLocation, appKey: string): boolean {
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
