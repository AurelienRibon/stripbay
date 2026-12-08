import { createRouter, createWebHistory, type RouteLocationNormalized, type RouteLocationRaw } from 'vue-router';
import { apps } from './composables/apps';
import { pageReady } from './composables/pageReady';
import { landScroll } from './composables/pageTransition';
import { hidePrivate, visibleAppOfTicketId } from './composables/privacy';
import { fetchEventBrief } from './lib/api';
import { eventLocation, eventOfHash } from './ticket/eventAddress';
import { revealEvent } from './ticket/revealEvent';
import AgentsView from './views/AgentsView.vue';
import AppView from './views/AppView.vue';
import EventView from './views/EventView.vue';
import JournalView from './views/JournalView.vue';
import NotFoundView from './views/NotFoundView.vue';
import OverviewView from './views/OverviewView.vue';
import SettingsView from './views/SettingsView.vue';
import TicketView from './views/TicketView.vue';

// `stripbay open` links to these exact paths.
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: OverviewView },
    { path: '/agents', name: 'agents', component: AgentsView },
    { path: '/journal', name: 'journal', component: JournalView },
    { path: '/settings', name: 'settings', component: SettingsView },
    { path: '/a/:appKey', name: 'app', component: AppView, props: true },
    { path: '/t/:ticketId', name: 'ticket', component: TicketView, props: true },
    { path: '/e/:eventId(\\d+)', name: 'event', component: EventView, props: true, beforeEnter: toTicketOfEvent },
    { path: '/:rest(.*)*', name: 'not-found', component: NotFoundView },
  ],
  // Back to a list, its scroll waits for its rows: the page is too short to scroll into before. An event named in
  // the address (/t/BAY-160#e2838) comes into view once its ticket shows, gliding there from the same ticket.
  // The router asks again on a link to the address already open: the event comes back into view. A page transition
  // makes the scroll itself, as it captures the new page.
  scrollBehavior: async (to, from, saved) => {
    if (saved || eventOfHash(to.hash) !== null) await pageReady();
    landScroll(() => placePage(to, from, saved));
  },
});

// Where the page lands: where it was left (Back, Forward), on the event named in its address, else at its top.
function placePage(to: RouteLocationNormalized, from: RouteLocationNormalized, saved: ScrollToOptions | null): void {
  const samePage = to.path === from.path;
  const event = eventOfHash(to.hash);
  if (saved) window.scrollTo(saved);
  else if (event !== null && revealEvent(event, { glide: samePage })) return;
  else if (!samePage) window.scrollTo({ top: 0 });
}

// /e/2838 is how a text links to an event, whose ticket it does not know: the address of the event on its ticket
// takes its place. From that very ticket, no history entry is added: Back still leaves the ticket. An event with
// no ticket to show stays on EventView, which says so.
async function toTicketOfEvent(
  to: RouteLocationNormalized,
  from: RouteLocationNormalized,
): Promise<RouteLocationRaw | true> {
  const brief = await fetchEventBrief(Number(to.params.eventId)).catch(() => null);
  if (!brief || !(await isShown(brief.ticketId))) return true;
  const location = eventLocation(brief);
  return { ...location, replace: from.path === location.path };
}

// Which apps are private is only known once they are loaded.
async function isShown(ticketId: string): Promise<boolean> {
  if (!hidePrivate.value) return true;
  if (apps.loading.value) await apps.reload();
  return visibleAppOfTicketId(ticketId) !== undefined;
}
