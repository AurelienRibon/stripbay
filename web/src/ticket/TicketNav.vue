<script setup lang="ts">
import { Rows3 } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import type { App, AppWithCounts, TicketSummary } from '../../../src/core/types';
import BlockHead from '../app/BlockHead.vue';
import { GROUPS, inGroup, type Group } from '../app/groups';
import { appTickets } from '../app/tickets';
import RelTime from '../components/RelTime.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { openCount } from '../composables/apps';
import { holdPage } from '../composables/pageReady';

// The tickets of the app beside the open one, in a wide window: the groups of its list, a row per ticket, the open
// one marked. A row opens its ticket in place of this one, so Back still leaves for the list. The column scrolls on
// its own and its size depends on the window only: nothing in it moves the ticket.
const props = defineProps<{ app: AppWithCounts; current: string }>();

const tickets = appTickets.use(() => props.app.key);
holdPage(() => !tickets.loading.value);
const groups = computed(() => groupsOf(tickets.data.value ?? [], props.app, props.current));

// The open ticket stays in sight as the owner goes from one to the next with the keyboard.
const list = ref<HTMLElement>();
watch(
  () => [props.current, groups.value.length],
  () => {
    const row = list.value?.querySelector<HTMLElement>('[aria-current]');
    if (list.value && row) keepInSight(row, list.value);
  },
  { flush: 'post', immediate: true },
);
</script>

<script lang="ts">
const CLOSED_SHOWN = 5; // closed tickets pile up: the last ones, and the open ticket when it is one of them

interface NavGroup {
  group: Group;
  tickets: TicketSummary[];
}

function groupsOf(tickets: TicketSummary[], app: App, current: string): NavGroup[] {
  return GROUPS.map((group) => ({ group, tickets: shownOf(inGroup(tickets, group, app), group, current) })).filter(
    (entry) => entry.tickets.length,
  );
}

function shownOf(members: TicketSummary[], group: Group, current: string): TicketSummary[] {
  if (!group.collapsible) return members;
  return members.filter((ticket, index) => index < CLOSED_SHOWN || ticket.id === current);
}

// Scrolls the list alone, by what the row lacks to show whole: the page does not move.
function keepInSight(row: HTMLElement, list: HTMLElement): void {
  const box = row.getBoundingClientRect();
  const frame = list.getBoundingClientRect();
  const fade = parseFloat(getComputedStyle(list).paddingBottom);
  if (box.top < frame.top) list.scrollTop -= frame.top - box.top;
  else if (box.bottom > frame.bottom - fade) list.scrollTop += box.bottom - frame.bottom + fade;
}
</script>

<template>
  <nav class="ticket-nav" :aria-label="`Tickets of ${app.name}`">
    <BlockHead :icon="Rows3" :note="openCount(app)">Tickets</BlockHead>
    <div ref="list" class="list">
      <section v-for="{ group, tickets: members } in groups" :key="group.key" class="group">
        <h3 class="group-label">{{ group.label }}</h3>
        <RouterLink
          v-for="ticket in members"
          :key="ticket.id"
          :to="`/t/${ticket.id}`"
          replace
          :class="['row', { current: ticket.id === current }]"
          :aria-current="ticket.id === current ? 'page' : undefined"
          data-nav
        >
          <StatusIcon :status="ticket.status" class="mark" />
          <span class="text">
            <span class="title truncate">{{ ticket.title }}</span>
            <span class="about">
              <span class="callsign">{{ ticket.id }}</span>
              <RelTime :at="ticket.updatedAt" />
            </span>
          </span>
        </RouterLink>
      </section>
    </div>
  </nav>
</template>

<style scoped>
/* Stuck at the top of the window and as tall as the page leaves it. Like the header of the ticket, it carries the
   page top in its padding. */
.ticket-nav {
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--s12));
  min-width: 0;
  padding-top: var(--page-top);
}

/* From one ticket to the next, the column stays as it is while the ticket fades through (page-transition.css). */
:root[data-page-transition='switch'] .ticket-nav {
  view-transition-name: ticket-nav;
}

/* As tall as the header line: it sits on it, with the Back button. */
.ticket-nav :deep(.block-head) {
  flex: none;
  height: var(--head-height);
}

/* Its side margins leave room for the rows to light up past their text. */
.list {
  flex: 1;
  min-height: 0;
  margin: 0 -8px;
  padding-bottom: var(--s10);
  overflow-y: auto;
  overscroll-behavior: contain;
  mask-image: linear-gradient(to bottom, #000 calc(100% - var(--s10)), transparent);
}

.group + .group {
  margin-top: var(--s4);
}

.group-label {
  margin: 0 8px 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.row {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr);
  gap: 10px;
  padding: 7px 8px;
  border-radius: var(--radius-sm);
  transition: background-color 120ms var(--ease-out);
}

.row:hover {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.row.current {
  background: var(--accent-soft);
}

.mark {
  margin-top: 2px;
}

.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.title {
  color: var(--ink);
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.4;
}

.about {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.about .callsign {
  font-weight: 500;
}
</style>
