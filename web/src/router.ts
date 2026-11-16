import { createRouter, createWebHistory } from 'vue-router';
import { pageReady } from './composables/pageReady';
import AgentsView from './views/AgentsView.vue';
import AppView from './views/AppView.vue';
import JournalView from './views/JournalView.vue';
import NotFoundView from './views/NotFoundView.vue';
import OverviewView from './views/OverviewView.vue';
import SettingsView from './views/SettingsView.vue';
import TicketView from './views/TicketView.vue';

// `docket open` links to these exact paths.
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: OverviewView },
    { path: '/agents', name: 'agents', component: AgentsView },
    { path: '/journal', name: 'journal', component: JournalView },
    { path: '/settings', name: 'settings', component: SettingsView },
    { path: '/a/:appKey', name: 'app', component: AppView, props: true },
    { path: '/t/:ticketId', name: 'ticket', component: TicketView, props: true },
    { path: '/:rest(.*)*', name: 'not-found', component: NotFoundView },
  ],
  // Back to a list, its scroll waits for its rows: the page is too short to scroll into before.
  scrollBehavior: async (to, from, saved) => {
    if (saved) await pageReady();
    return saved ?? (to.path === from.path ? false : { top: 0 });
  },
});
