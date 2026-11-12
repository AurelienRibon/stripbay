<script setup lang="ts">
import { Pencil, Search } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import type { App, TicketStatus, TicketSummary, TicketType } from '../../../src/core/types';
import QuickAdd from '../components/QuickAdd.vue';
import StatusGroup, { type GroupIcon } from '../app/StatusGroup.vue';
import DeleteApp from '../app/DeleteApp.vue';
import AppDot from '../components/AppDot.vue';
import StateMessage from '../components/StateMessage.vue';
import TypeIcon from '../components/TypeIcon.vue';
import { apps, needsYouCount, openCount, ticketCount } from '../composables/apps';
import { useFlashes } from '../composables/flashes';
import { useOverlay } from '../composables/overlay';
import { visibleAppsByKey } from '../composables/privacy';
import { useResource } from '../composables/resource';
import { usePageTitle } from '../composables/title';
import { fetchTickets } from '../lib/api';
import { STATUSES, TYPE_META, TYPES } from '../lib/meta';
import { awaitingMerge } from '../lib/prs';

const props = defineProps<{ appKey: string }>();

const tickets = useResource(
  () => fetchTickets({ app: props.appKey }),
  () => props.appKey,
);
// A hidden private app reads as unknown, and its tickets wait until the app shows.
const app = computed(() => visibleAppsByKey.value.get(props.appKey));
usePageTitle(() => app.value?.name ?? props.appKey);
const unknownApp = computed(() => !apps.loading.value && !app.value);

const typeFilter = ref<TicketType | 'all'>('all');
const textFilter = ref('');
// Waits for the app: the Merging group depends on it.
const flashing = useFlashes(
  () => (app.value ? tickets.data.value : undefined),
  (ticket) => groupOf(ticket, app.value),
);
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
  GROUPS.map((group) => ({ ...group, tickets: inGroup(filtered.value, group, app.value) })).filter(
    (group) => group.tickets.length,
  ),
);
const filtering = computed(() => typeFilter.value !== 'all' || textFilter.value.trim() !== '');

function clearFilters(): void {
  typeFilter.value = 'all';
  textFilter.value = '';
}
</script>

<script lang="ts">
type GroupKey = 'needs' | 'merging' | 'doing' | 'todo' | 'backlog' | 'closed';

interface Group {
  key: GroupKey;
  label: string;
  icon: GroupIcon;
  closing?: boolean; // most recently closed first, rather than by priority
  collapsible?: boolean;
}

// What needs the owner first, then the approved work Docket is still merging, closed work folded at the bottom.
const GROUPS: Group[] = [
  { key: 'needs', label: 'Needs you', icon: 'blocked' },
  { key: 'merging', label: 'Merging', icon: 'merging', closing: true },
  { key: 'doing', label: 'Doing', icon: 'doing' },
  { key: 'todo', label: 'Todo', icon: 'todo' },
  { key: 'backlog', label: 'Backlog', icon: 'backlog' },
  { key: 'closed', label: 'Closed', icon: 'done', closing: true, collapsible: true },
];

const GROUP_OF_STATUS: Record<TicketStatus, GroupKey> = {
  blocked: 'needs',
  review: 'needs',
  doing: 'doing',
  todo: 'todo',
  backlog: 'backlog',
  done: 'closed',
  dropped: 'closed',
};

const TYPE_FILTERS: { value: TicketType | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  ...TYPES.map((value) => ({ value, label: plural(value) })),
];

// The API sorts by priority; groups keep that order, by status first when a group has several.
function inGroup(tickets: TicketSummary[], group: Group, app: App | undefined): TicketSummary[] {
  const members = tickets.filter((ticket) => groupOf(ticket, app) === group.key);
  if (group.closing) return members.sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''));
  const rank = (ticket: TicketSummary) => STATUSES.indexOf(ticket.status);
  return members.sort((a, b) => rank(a) - rank(b));
}

// An approved ticket is not finished while Docket still has one of its pull requests to merge.
function groupOf(ticket: TicketSummary, app: App | undefined): GroupKey {
  return awaitingMerge(ticket, app).length ? 'merging' : GROUP_OF_STATUS[ticket.status];
}

function matchesText(ticket: TicketSummary, text: string): boolean {
  const needle = text.trim().toLowerCase();
  if (!needle) return true;
  return [ticket.id, ticket.title, ticket.body, ...ticket.tags].some((value) => value.toLowerCase().includes(needle));
}

function plural(type: TicketType): string {
  return `${TYPE_META[type].label}s`;
}
</script>

<template>
  <div class="page">
    <StateMessage v-if="unknownApp" title="This app does not exist" tone="error">
      There is no app with the key <code>{{ appKey }}</code>. <code>docket apps</code> lists them.
    </StateMessage>

    <template v-else>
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
          <span v-if="needsYouCount(app)" class="attention">{{ needsYouCount(app) }} need you</span>
          <button type="button" class="btn btn-ghost btn-sm" @click="editApp.open(app.key)">
            <Pencil />
            Edit app
          </button>
          <DeleteApp v-if="!ticketCount(app)" :app="app" />
        </div>
        <p v-if="apps.loading.value" class="description">
          <span class="skeleton" style="width: 320px; height: 10px" />
        </p>
        <p v-else-if="app?.description" class="description">{{ app.description }}</p>
      </header>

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

      <div class="list">
        <StateMessage v-if="tickets.error.value && !tickets.data.value" title="Could not load the tickets" tone="error">
          {{ tickets.error.value }}
        </StateMessage>
        <div v-else-if="tickets.loading.value || !app" class="skeletons" aria-label="Loading">
          <div v-for="n in 7" :key="n" class="skeleton-row">
            <span class="skeleton" style="width: 60px; height: 10px" />
            <span class="skeleton" :style="{ width: `${30 + ((n * 17) % 40)}%`, height: '10px' }" />
          </div>
        </div>
        <StateMessage v-else-if="!tickets.data.value?.length" :title="`No tickets in ${app?.name ?? appKey} yet`">
          Type a title above and press Enter. Agents add tickets with
          <code>docket add {{ appKey }} "Title" -t bug</code>.
        </StateMessage>
        <StateMessage v-else-if="!groups.length" title="No ticket matches these filters">
          <button type="button" class="btn btn-sm" @click="clearFilters">Clear filters</button>
        </StateMessage>
        <template v-else>
          <StatusGroup
            v-for="group in groups"
            :key="group.key"
            :group-key="group.key"
            :label="group.label"
            :icon="group.icon"
            :tickets="group.tickets"
            :collapsible="group.collapsible && !filtering"
            :flashing="flashing"
          />
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page {
  max-width: 1240px;
  padding: var(--s8) var(--s10) var(--s12);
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
  min-height: 35px;
}

h1 {
  font-size: var(--text-3xl);
  letter-spacing: -0.015em;
}

.summary {
  display: flex;
  align-items: center;
  gap: 14px;
  color: var(--ink-3);
  font-weight: 500;
}

.attention {
  color: var(--amber);
}

.description {
  grid-column: 1 / -1;
  max-width: 72ch;
  color: var(--ink-3);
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
    padding: var(--s6) var(--s6) var(--s10);
  }

  .filters {
    flex-wrap: wrap;
  }
}
</style>
