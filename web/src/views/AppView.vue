<script setup lang="ts">
import { Hourglass, Pencil, Search } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import type { RouteLocationNormalized } from 'vue-router';
import type { TicketSummary, TicketType } from '../../../src/core/types';
import QuickAdd from '../components/QuickAdd.vue';
import AppRail from '../app/AppRail.vue';
import DeleteApp from '../app/DeleteApp.vue';
import FlightLayer from '../app/FlightLayer.vue';
import { useGlide } from '../app/glide';
import { GROUP_BY_KEY, GROUPS, groupOf, inGroup, isStuck } from '../app/groups';
import { growIn, shrinkOut } from '../app/motion';
import { appMoves, RAIL_QUERY } from '../app/rail';
import StatusGroup from '../app/StatusGroup.vue';
import AppDot from '../components/AppDot.vue';
import StateMessage from '../components/StateMessage.vue';
import TypeIcon from '../components/TypeIcon.vue';
import { apps, openCount, reviewCount, stuckCount, ticketCount, waitingCount } from '../composables/apps';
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
  GROUPS.map((group) => ({ key: group.key, tickets: inGroup(filtered.value, group, app.value) })).filter(
    (group) => group.tickets.length,
  ),
);
const callsByGroup = computed(
  () =>
    new Map(
      groups.value.map((group) => [group.key, group.tickets.reduce((sum, ticket) => sum + ticket.openRequests, 0)]),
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
const { scene, open, ticketOf, toggleFold, showMore } = useGlide(
  {
    groups: () => (app.value && tickets.data.value ? groups.value : undefined),
    context: () => [props.appKey, typeFilter.value, textFilter.value].join('\n'),
    foldable: () => !filtering.value,
    stuck: (ticket) => isStuck(ticket, app.value),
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

async function prefetch(to: RouteLocationNormalized): Promise<void> {
  const app = String(to.params.appKey);
  const moves = matchMedia(RAIL_QUERY).matches ? appMoves.prefetch(app) : null;
  await Promise.all([appTickets.prefetch(app), appPins.prefetch(app), moves]);
}
</script>

<template>
  <div :class="['page', { railed }]">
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

        <div ref="list" class="list">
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
                @toggle="toggleFold"
                @more="showMore(group.key)"
              />
            </TransitionGroup>
            <FlightLayer :flights="scene.flights" :ticket-of="ticketOf" />
          </template>
        </div>
      </div>

      <AppRail v-if="railed && app" :key="app.key" :app="app" />
    </template>
  </div>
</template>

<style scoped>
.page {
  max-width: 1240px;
  padding: var(--page-top) var(--s10) var(--s12);
}

/* The list keeps its width up to 1160 px, the column on its right 360 px: neither depends on what they show. */
.railed {
  display: grid;
  grid-template-columns: minmax(0, 1160px) 360px;
  column-gap: var(--s12);
  align-items: start;
  max-width: none;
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

@media (max-width: 1000px) {
  .page {
    padding: var(--page-top) var(--s6) var(--s10);
  }

  .filters {
    flex-wrap: wrap;
  }
}
</style>
