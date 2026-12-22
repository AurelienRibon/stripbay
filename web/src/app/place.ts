import type { InjectionKey, Ref } from 'vue';
import type { RouteLocationNormalizedLoaded } from 'vue-router';

// The place of a ticket beside the list of its app. In a window wide enough for both, a ticket picked in the list
// opens on its right, where the column of the app stands, and the list stays as it is: the ticket is named in the
// address of the list (/a/storm?ticket=STORM-3). Narrower, a ticket opens as its own page.

// The sidebar (244), the list at its widest (1160), and 620 px for the ticket, with the margins and the gap.
export const PLACE_QUERY = '(min-width: 2152px)';

// Wider still, the ticket shows on its two columns there, as on its page: 380 px more.
export const PLACE_COLUMNS_QUERY = '(min-width: 2532px)';

// On a large screen, the list grows too, and the ticket shows on three columns, its timeline beside its description:
// 1160 px for the list, two columns of 600 px to read, and the panel of the agent.
export const PLACE_SPREAD_QUERY = '(min-width: 3200px)';

export const PLACE_PARAM = 'ticket';

// The id of the ticket in the place, for its row in the list to say so. Null when there is none.
export const PLACED_TICKET: InjectionKey<Readonly<Ref<string | null>>> = Symbol('placed ticket');

// What scrolls a ticket shown in the place. A ticket that finds none is its own page: the window scrolls it.
export const PLACE_SCROLLER: InjectionKey<Readonly<Ref<HTMLElement | undefined>>> = Symbol('place scroller');

// The address of a list without the ticket in its place.
export function withoutPlace(route: RouteLocationNormalizedLoaded): RouteLocationNormalizedLoaded['query'] {
  const { [PLACE_PARAM]: _placed, ...query } = route.query;
  return query;
}

// The ticket named in the address of a list, whatever the width of the window. Null on any other page.
export function placedTicketOf(route: RouteLocationNormalizedLoaded): string | null {
  const id = route.query[PLACE_PARAM];
  return route.name === 'app' && typeof id === 'string' && id ? id.toUpperCase() : null;
}
