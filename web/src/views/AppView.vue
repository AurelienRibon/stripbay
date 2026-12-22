<script setup lang="ts">
import { Hourglass, Pencil, Search } from 'lucide-vue-next';
import { computed, provide, ref, watch } from 'vue';
import { useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import type { TicketSummary, TicketType } from '../../../src/core/types';
import QuickAdd from '../components/QuickAdd.vue';
import AppRail from '../app/AppRail.vue';
import DeleteApp from '../app/DeleteApp.vue';
import FlightLayer from '../app/FlightLayer.vue';
import { useGlide, type GlideGroup } from '../app/glide';
import { GROUP_BY_KEY, GROUPS, groupOf, inGroup, isMerge, isStuck, type GroupKey } from '../app/groups';
import { growIn, shrinkOut } from '../app/motion';
import {
  PLACE_PARAM,
  PLACE_QUERY,
  PLACE_SCROLLER,
  PLACE_SPREAD_QUERY,
  PLACED_TICKET,
  placedTicketOf,
  withoutPlace,
} from '../app/place';
import { appMoves, RAIL_QUERY } from '../app/rail';
import StatusGroup from '../app/StatusGroup.vue';
import AppDot from '../components/AppDot.vue';
import StateMessage from '../components/StateMessage.vue';
import TypeIcon from '../components/TypeIcon.vue';
import {
  appOfTicketId,
  apps,
  openCount,
  reviewCount,
  stuckCount,
  ticketCount,
  waitingCount,
} from '../composables/apps';
import { useMediaQuery } from '../composables/mediaQuery';
import { useOverlay } from '../composables/overlay';
import { holdPage } from '../composables/pageReady';
import { visibleAppsByKey } from '../composables/privacy';
import { pageData } from '../composables/resource';
import { usePageTitle } from '../composables/title';
import { fetchTickets } from '../lib/api';
import { TYPE_META, TYPES } from '../lib/meta';
import { appPins } from '../pins/pinning';
import PinShelf from '../pins/PinShelf.vue';
import { ticketData } from '../ticket/ticketData';
import TicketView from './TicketView.vue';

const props = defineProps<{ appKey: string }>();
// The navigation waits for the tickets, the pins and the owner's moves (pageData). Another app keeps this page: its
// list, already whole, replaces the one on screen in place and glides from it.
defineOptions({ beforeRouteEnter: prefetch, beforeRouteUpdate: prefetch });

const tickets = appTickets.use(() => props.appKey);
// A hidden private app reads as unknown, and its tickets wait until the app shows.
const app = computed(() => visibleAppsByKey.value.get(props.appKey));
usePageTitle(() => app.value?.name ?? props.appKey);
const unknownApp = computed(() => !apps.loading.value && !app.value);
holdPage(() => !tickets.loading.value && !apps.loading.value);

// A wide window gives the list a column on its right, which takes the pins (rail.ts).
const railed = useMediaQuery(RAIL_QUERY);

// A wider one gives a ticket picked in the list its place there too, instead of the column (place.ts).
const roomy = useMediaQuery(PLACE_QUERY);
const spread = useMediaQuery(PLACE_SPREAD_QUERY);
const route = useRoute();
const router = useRouter();
const place = useOverlay(PLACE_PARAM);
const placedId = computed(() => {
  const id = place.value.value?.toUpperCase();
  return id && appOfTicketId(id)?.key === app.value?.key ? id : null;
});
const placed = computed(() => (roomy.value ? placedId.value : null));
const placeScroller = ref<HTMLElement>();
provide(PLACED_TICKET, placed);
provide(PLACE_SCROLLER, placeScroller);
// A window too narrow for the place, at once or once resized: the ticket stays open, as its own page.
watch(
  [placedId, roomy],
  ([id, room]) => {
    if (id && !room) void openAsPage(id);
  },
  { immediate: true },
);

// The list stays behind the page: Back returns to it.
async function openAsPage(id: string): Promise<void> {
  await router.replace({ query: withoutPlace(route) });
  await router.push(`/t/${id}`);
}

// A click on a ticket of the list, or Enter on it: it opens in the place. A click that asks for a tab or a window
// keeps its link, to the page of the ticket.
function pick(event: MouseEvent): void {
  if (!roomy.value || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest('a[data-nav]') : null;
  const id = link?.getAttribute('href')?.match(/^\/t\/([^/?#]+)$/)?.[1];
  if (!id) return;
  event.preventDefault(); // the link stands down
  place.open(id);
}

const typeFilter = ref<TicketType | 'all'>('all');
const textFilter = ref('');
const editApp = useOverlay('edit-app');

watch(
  () => props.appKey,
  () => {
    typeFilter.value = 'all';
    textFilter.value = '';
  },
);

const filtered = computed(() =>
  (tickets.data.value ?? []).filter(
    (ticket) =>
      (typeFilter.value === 'all' || ticket.type === typeFilter.value) && matchesText(ticket, textFilter.value),
  ),
);
const groups = computed(() =>
  GROUPS.map((group) => ({ key: group.key, items: inGroup(filtered.value, group, app.value) })).filter(
    (group) => group.items.length,
  ),
);
const callsByGroup = computed(
  () =>
    new Map(
      groups.value.map((group) => [group.key, group.items.reduce((sum, ticket) => sum + ticket.openRequests, 0)]),
    ),
);
const filtering = computed(() => typeFilter.value !== 'all' || textFilter.value.trim() !== '');
const stuckMerges = computed(
  () =>
    filtered.value.filter((ticket) => groupOf(ticket, app.value) === 'merging' && isStuck(ticket, app.value)).length,
);

// The list on screen glides to the groups above rather than jumping. It waits for the app: the Merging group
// depends on it.
const list = ref<HTMLElement | null>(null);
const open = ref(false); // Closed unfolded, as asked
const {
  scene,
  itemOf: ticketOf,
  showMore,
} = useGlide(
  {
    layout: LAYOUT,
    groups: () => (app.value && tickets.data.value ? groups.value : undefined),
    context: () => [props.appKey, typeFilter.value, textFilter.value].join('\n'),
    // Not while filtering: Closed shows its matches.
    unfolded: () => open.value || filtering.value,
    words: (ticket) => `${ticket.priority}\n${ticket.title}\n${ticket.body}\n${ticket.waiting?.reason ?? ''}`,
    stuck: (ticket) => isStuck(ticket, app.value),
    merged: isMerge,
  },
  list,
);

function clearFilters(): void {
  typeFilter.value = 'all';
  textFilter.value = '';
}
</script>

<script lang="ts">
const appTickets = pageData((app: string) => fetchTickets({ app }));

// Folded, Closed keeps what just closed in sight for a while before taking it in.
const LAYOUT: GlideGroup<GroupKey>[] = GROUPS.map(({ key, tone, collapsible }) => ({
  key,
  tone,
  folds: collapsible,
  lingers: collapsible,
}));

const TYPE_FILTERS: { value: TicketType | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  ...TYPES.map((value) => ({ value, label: plural(value) })),
];

function matchesText(ticket: TicketSummary, text: string): boolean {
  const needle = text.trim().toLowerCase();
  if (!needle) return true;
  return [ticket.id, ticket.title, ticket.body, ...ticket.tags].some((value) => value.toLowerCase().includes(needle));
}

function plural(type: TicketType): string {
  return `${TYPE_META[type].label}s`;
}

async function prefetch(to: RouteLocationNormalized, from: RouteLocationNormalized): Promise<void> {
  const app = String(to.params.appKey);
  const placedId = placedTicketOf(to);
  const ticket = placedId && matchMedia(PLACE_QUERY).matches ? ticketData.prefetch(placedId) : null;
  // The same list, only its place changes: the ticket alone is waited for.
  if (to.path === from.path) return void (await ticket);
  const moves = matchMedia(RAIL_QUERY).matches ? appMoves.prefetch(app) : null;
  await Promise.all([appTickets.prefetch(app), appPins.prefetch(app), moves, ticket]);
}
</script>

<template>
  <div :class="['page', { railed, spread }]">
    <StateMessage v-if="unknownApp" title="This app does not exist" tone="error">
      There is no app with the key <code>{{ appKey }}</code>. <code>stripbay apps</code> lists them.
    </StateMessage>

    <template v-else>
      <div class="board">
        <header class="head">
          <div v-if="apps.loading.value" class="name">
            <span class="skeleton" style="width: 180px; height: 22px" />
          </div>
          <div v-else class="name">
            <AppDot v-if="app" :color="app.color" :size="12" />
            <h1>{{ app?.name ?? appKey }}</h1>
          </div>
          <div v-if="app" class="summary num">
            <span>{{ openCount(app) }} open</span>
            <span v-if="reviewCount(app)" class="to-review">{{ reviewCount(app) }} in review</span>
            <span v-if="stuckCount(app)" class="attention">{{ stuckCount(app) }} need you</span>
            <span v-if="waitingCount(app)" class="waiting"><Hourglass />{{ waitingCount(app) }} waiting</span>
            <button type="button" class="btn btn-ghost btn-sm" @click="editApp.open(app.key)">
              <Pencil />
              Edit app
            </button>
            <DeleteApp v-if="!ticketCount(app)" :app="app" />
          </div>
        </header>

        <PinShelf v-if="app && !railed" :key="app.key" :app="app" />
        <QuickAdd :app-key="appKey" />

        <div class="filters">
          <div class="segmented" role="group" aria-label="Filter by type">
            <button
              v-for="filter in TYPE_FILTERS"
              :key="filter.value"
              type="button"
              :aria-pressed="typeFilter === filter.value"
              @click="typeFilter = filter.value"
            >
              <TypeIcon v-if="filter.value !== 'all'" :type="filter.value" />
              {{ filter.label }}
            </button>
          </div>
          <label class="text-filter">
            <Search />
            <input
              v-model="textFilter"
              placeholder="Filter"
              aria-label="Filter tickets by text"
              @keydown.esc="textFilter = ''"
            />
          </label>
        </div>

        <div ref="list" class="list" @click.capture="pick">
          <StateMessage
            v-if="tickets.error.value && !tickets.data.value"
            title="Could not load the tickets"
            tone="error"
          >
            {{ tickets.error.value }}
          </StateMessage>
          <div v-else-if="tickets.loading.value || !app" class="skeletons" aria-label="Loading">
            <div v-for="n in 7" :key="n" class="skeleton-row">
              <span class="skeleton" style="width: 60px; height: 10px" />
              <span class="skeleton" :style="{ width: `${30 + ((n * 17) % 40)}%`, height: '10px' }" />
            </div>
          </div>
          <StateMessage v-else-if="!tickets.data.value?.length" :title="`No tickets in ${app?.name ?? appKey} yet`">
            Write what you want done above and press Enter, then Launch an agent on it. Agents add tickets too, with
            <code>stripbay add {{ appKey }} "Title" -t bug</code>.
          </StateMessage>
          <StateMessage v-else-if="!groups.length" title="No ticket matches these filters">
            <button type="button" class="btn btn-sm" @click="clearFilters">Clear filters</button>
          </StateMessage>
          <template v-else>
            <TransitionGroup tag="div" :css="false" @enter="growIn" @leave="shrinkOut">
              <StatusGroup
                v-for="group in scene.groups"
                :key="group.key"
                :group="group"
                :ticket-of="ticketOf"
                :foldable="!filtering && GROUP_BY_KEY[group.key].collapsible === true"
                :open="open"
                :note="group.key === 'merging' && stuckMerges ? `${stuckMerges} stuck` : undefined"
                :calls="callsByGroup.get(group.key)"
                @toggle="open = !open"
                @more="showMore(group.key)"
              />
            </TransitionGroup>
            <FlightLayer :flights="scene.flights" :ticket-of="ticketOf" />
          </template>
        </div>
      </div>

      <Transition name="beside">
        <div v-if="placed" :key="placed" ref="placeScroller" class="place">
          <TicketView :ticket-id="placed" class="ticket" />
        </div>
      </Transition>
      <Transition name="beside">
        <AppRail v-if="!placed && railed && app" :key="app.key" :app="app" class="rail" />
      </Transition>
    </template>
  </div>
</template>

<style scoped>
.page {
  max-width: 1240px;
  padding: var(--page-top) var(--s10) var(--s12);
}

/* The list takes its 1160 px first, what stands on its right the rest, from 360 px: neither depends on what they
   show. */
.railed {
  display: grid;
  grid-template-columns: minmax(0, 1160px) minmax(360px, 1fr);
  column-gap: var(--s12);
  align-items: start;
  max-width: none;
}

.rail {
  max-width: 360px;
}

.rail,
.place {
  grid-area: 1 / 2;
}

/* A ticket and the column turn into each other: what goes fades out under what comes. */
.beside-leave-active {
  pointer-events: none;
  transition: opacity 180ms ease-in-out;
}

.rail.beside-enter-active {
  transition: opacity 180ms ease-in-out;
}

.beside-leave-to,
.rail.beside-enter-from {
  opacity: 0;
}

/* A ticket after another, or the column of another app: the former goes at once. */
.place.beside-leave-active:not(:has(~ .rail)),
.rail.beside-leave-active:not(.place ~ .rail) {
  display: none;
}

/* A large screen is shared whole: a third for the list, from its 1160 px, the rest for the ticket. The list keeps
   that width without a ticket, for nothing to move when one opens. */
.railed.spread {
  grid-template-columns: minmax(1160px, 1fr) minmax(360px, 2fr);
}

/* The place of a ticket: as tall as the window, over the margins of the page, and scrolling on its own. A rule
   parts it from the list, in the middle of their gap. */
.place {
  position: sticky;
  top: 0;
  height: 100vh;
  margin: calc(-1 * var(--page-top)) 0 calc(-1 * var(--s12)) calc(var(--s12) / -2);
  padding-left: calc(var(--s12) / 2);
  border-left: 1px solid var(--line);
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* The ticket keeps no margin of a page there, the list has them. The toasts stay centered on the list. */
.place > .ticket {
  max-width: none;
  padding: 0 0 var(--s12);
  animation: place-in 200ms var(--ease-out);
}

.place :deep(.main) {
  anchor-name: none;
}

@keyframes place-in {
  from {
    opacity: 0;
    translate: 0 6px;
  }
}

/* The toasts center on the list, not on the whole page with its column (App.vue). */
.board {
  min-width: 0;
  anchor-name: --page;
}

.head {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  row-gap: 4px;
  margin-bottom: var(--s6);
}

.name {
  display: flex;
  align-items: center;
  gap: 12px;
  height: var(--head-height);
}

h1 {
  font-size: var(--text-3xl);
  font-weight: var(--title-weight);
  line-height: var(--head-height);
  letter-spacing: var(--title-tracking);
}

.summary {
  display: flex;
  align-items: center;
  gap: 14px;
  color: var(--ink-3);
  font-weight: 500;
}

.to-review {
  color: var(--violet);
}

.attention {
  color: var(--amber);
}

.waiting {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--teal);
}

.waiting svg {
  width: 13px;
  height: 13px;
}

.filters {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s3);
  margin: var(--s5) 0 var(--s4);
}

.text-filter {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 220px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--ink-3);
}

.text-filter:focus-within {
  border-color: var(--accent);
}

.text-filter svg {
  width: 14px;
  height: 14px;
}

.text-filter input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: none;
  font-size: var(--text-md);
  color: var(--ink);
}

.text-filter input:focus {
  outline: none;
}

.list {
  position: relative;
  container-type: inline-size;
  margin: 0 -8px;
}

.list > :deep(.state) {
  margin: var(--s2) 8px 0;
}

.skeletons {
  display: flex;
  flex-direction: column;
}

.skeleton-row {
  display: flex;
  align-items: center;
  gap: 24px;
  height: 40px;
  padding: 0 12px 0 40px;
}

@media (min-width: 2560px) {
  .rail {
    max-width: none;
  }
}

@media (max-width: 1000px) {
  .page {
    padding: var(--page-top) var(--s6) var(--s10);
  }

  .filters {
    flex-wrap: wrap;
  }
}
</style>
