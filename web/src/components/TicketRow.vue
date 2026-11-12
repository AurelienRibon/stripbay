<script setup lang="ts">
import { LoaderCircle, Paperclip } from 'lucide-vue-next';
import { computed } from 'vue';
import type { Priority, TicketStatus, TicketSummary } from '../../../src/core/types';
import { appsByKey } from '../composables/apps';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { updateTicket } from '../lib/api';
import { CLOSED, KIND_META } from '../lib/meta';
import { awaitingMerge } from '../lib/prs';
import AppDot from './AppDot.vue';
import ApproveButton from './ApproveButton.vue';
import LiveDot from './LiveDot.vue';
import PrBadge from './PrBadge.vue';
import PriorityMenu from './PriorityMenu.vue';
import RelTime from './RelTime.vue';
import StatusMenu from './StatusMenu.vue';
import TypeIcon from './TypeIcon.vue';

// One row per ticket: the title on the full width, the last journal entry under it. The whole row opens
// the ticket; status and priority change in place, and a ticket in review is approved from here.
// A spinner before the title says a language model is rewriting it.
const props = defineProps<{ ticket: TicketSummary; showApp?: boolean }>();

const live = computed(() => props.ticket.sessions.find((session) => session.live)?.live ?? null);
const app = computed(() => appsByKey.value.get(props.ticket.app));
// Approved work Docket has not merged yet is not over: it does not fade out like closed tickets.
const closed = computed(() => CLOSED.has(props.ticket.status) && !awaitingMerge(props.ticket, app.value).length);

async function setStatus(status: TicketStatus): Promise<void> {
  if (await attempt(() => updateTicket(props.ticket.id, { status }))) requestRefresh();
}

async function setPriority(priority: Priority): Promise<void> {
  if (await attempt(() => updateTicket(props.ticket.id, { priority }))) requestRefresh();
}
</script>

<template>
  <div :class="['row', { closed }]">
    <PriorityMenu class="control" :priority="ticket.priority" @select="setPriority" />
    <span class="id num">{{ ticket.id }}</span>
    <StatusMenu class="control" :status="ticket.status" @select="setStatus" />
    <TypeIcon :type="ticket.type" class="type" />

    <span class="main">
      <LoaderCircle v-if="ticket.rewriting" class="rewriting" aria-label="Being rewritten" />
      <RouterLink :to="`/t/${ticket.id}`" class="link" data-nav>{{ ticket.title }}</RouterLink>
      <span v-for="tag in ticket.tags.slice(0, 3)" :key="tag" class="tag">{{ tag }}</span>
    </span>

    <span class="meta">
      <span v-if="showApp && app" class="app" :title="app.name"
        ><AppDot :color="app.color" :size="7" />{{ app.name }}</span
      >
      <PrBadge :prs="ticket.prs" />
      <span v-if="ticket.artifactCount" class="count num" :title="`${ticket.artifactCount} artifacts`">
        <Paperclip />{{ ticket.artifactCount }}
      </span>
      <LiveDot v-if="live" :status="live.status" />
      <ApproveButton v-if="ticket.status === 'review'" :ticket="ticket" short class="control" />
    </span>

    <RelTime :at="ticket.updatedAt" class="time" />

    <span v-if="ticket.lastEvent" class="last">
      <component
        :is="KIND_META[ticket.lastEvent.kind].icon"
        :class="['kind', `tone-${KIND_META[ticket.lastEvent.kind].tone}`]"
      />
      <span class="truncate">{{ ticket.lastEvent.title }}</span>
    </span>
  </div>
</template>

<style scoped>
/* The first line is 24px high whatever wraps under it: controls, id and time stay level with the title. */
.row {
  position: relative;
  display: grid;
  grid-template-columns: 24px 76px 24px 16px minmax(0, 1fr) auto 76px;
  align-items: start;
  gap: 1px 8px;
  min-height: 40px;
  padding: 8px 12px 8px 8px;
  border-radius: var(--radius-sm);
  line-height: 24px;
  transition: background-color 120ms var(--ease-out);
}

.row:hover {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.row:has(.link:focus-visible) {
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 55%, transparent);
}

.control {
  position: relative;
  z-index: 1;
}

.id {
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

.type {
  margin-top: 4px;
}

/* The title wraps on a second line before it is cut. */
.main {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  min-width: 0;
  padding: 2px 0;
  line-height: 20px;
  text-wrap: pretty;
}

.link {
  margin-right: 6px;
  color: var(--ink);
  font-weight: 500;
}

.tag {
  margin-right: 6px;
  vertical-align: 1px;
}

.rewriting {
  width: 13px;
  height: 13px;
  margin-right: 6px;
  vertical-align: -2px;
  color: var(--accent);
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.link:focus-visible {
  outline: none;
}

/* Stretched link: the whole row is clickable, menus sit above it. */
.link::after {
  content: '';
  position: absolute;
  inset: 0;
}

.closed .link,
.closed .id {
  color: var(--ink-3);
}

.last {
  grid-column: 5 / -1;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--ink-3);
  font-size: var(--text-sm);
  line-height: 18px;
}

.kind {
  flex: none;
  width: 13px;
  height: 13px;
  color: var(--tone);
}

.meta {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  min-height: 24px;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.app {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.count {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.count svg {
  width: 13px;
  height: 13px;
}

.time {
  color: var(--ink-3);
  font-size: var(--text-sm);
  text-align: right;
}

@container (max-width: 820px) {
  .row {
    grid-template-columns: 24px 76px 24px 16px minmax(0, 1fr) auto 64px;
  }
}
</style>
