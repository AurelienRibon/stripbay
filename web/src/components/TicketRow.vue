<script setup lang="ts">
import { LoaderCircle, Paperclip } from 'lucide-vue-next';
import { computed } from 'vue';
import type { Priority, TicketStatus, TicketSummary } from '../../../src/core/types';
import { awaitsAgent } from '../../../src/core/launch-rules';
import { appsByKey } from '../composables/apps';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { updateTicket } from '../lib/api';
import { CLOSED } from '../lib/meta';
import { ticketPresence } from '../lib/presence';
import { awaitingMerge } from '../lib/prs';
import AgentDot from './AgentDot.vue';
import AppDot from './AppDot.vue';
import ApproveButton from './ApproveButton.vue';
import MergeNote from './MergeNote.vue';
import PrBadge from './PrBadge.vue';
import PriorityMenu from './PriorityMenu.vue';
import QuickLaunch from './QuickLaunch.vue';
import RelTime from './RelTime.vue';
import StatusMenu from './StatusMenu.vue';
import TypeIcon from './TypeIcon.vue';

// One dense line per ticket, the title cut with an ellipsis. The whole row opens the ticket; status and
// priority change in place, a ticket in review is approved from here, and an agent is launched on one to do.
// A spinner before the title says a language model is rewriting it. `merged`: its merge just finished, it says
// so a moment before it leaves for Closed.
const props = defineProps<{ ticket: TicketSummary; showApp?: boolean; merged?: boolean }>();

const presence = computed(() => ticketPresence(props.ticket.status, props.ticket.sessions));
const app = computed(() => appsByKey.value.get(props.ticket.app));
// Approved work Docket has not merged yet is not over: it does not fade out like closed tickets.
const closed = computed(
  () => CLOSED.has(props.ticket.status) && !props.merged && !awaitingMerge(props.ticket, app.value).length,
);
const launchable = computed(() => awaitsAgent(props.ticket));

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
      <RouterLink :to="`/t/${ticket.id}`" class="link truncate" data-nav>{{ ticket.title }}</RouterLink>
      <span v-for="tag in ticket.tags.slice(0, 3)" :key="tag" class="tag">{{ tag }}</span>
    </span>

    <span class="meta">
      <span v-if="showApp && app" class="app" :title="app.name"
        ><AppDot :color="app.color" :size="7" />{{ app.name }}</span
      >
      <MergeNote :ticket="ticket" :merged="merged" />
      <PrBadge :prs="ticket.prs" />
      <span v-if="ticket.artifactCount" class="count num" :title="`${ticket.artifactCount} artifacts`">
        <Paperclip />{{ ticket.artifactCount }}
      </span>
      <AgentDot v-if="presence" :presence="presence" />
      <ApproveButton v-if="ticket.status === 'review'" :ticket="ticket" short class="control" />
    </span>

    <RelTime :at="ticket.updatedAt" class="time" />
    <QuickLaunch v-if="launchable" :ticket="ticket" class="quick" />
  </div>
</template>

<style scoped>
.row {
  position: relative;
  display: grid;
  grid-template-columns: 24px 76px 24px 16px minmax(0, 1fr) auto 76px;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 12px 0 8px;
  border-radius: var(--radius-sm);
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

.main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

/* A long line is hard to read: the title stops after about 90 characters, earlier when the row is narrow. */
.link {
  max-width: 76ch;
  color: var(--ink);
  font-weight: 500;
}

.tag {
  flex: none;
}

.rewriting {
  flex: none;
  width: 13px;
  height: 13px;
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

.meta {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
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
  transition: opacity 120ms var(--ease-out);
}

/* On a ticket an agent can take, the time gives its place to the launch button while the row is pointed at. */
.quick {
  position: absolute;
  inset: 0 12px 0 auto;
  z-index: 1;
  opacity: 0;
  transition: opacity 120ms var(--ease-out);
}

.row:is(:hover, :focus-within) .quick,
.quick.open {
  opacity: 1;
}

.row:is(:hover, :focus-within):has(.quick) .time,
.row:has(.quick.open) .time {
  opacity: 0;
}

@container (max-width: 820px) {
  .row {
    grid-template-columns: 24px 76px 24px 16px minmax(0, 1fr) auto 64px;
  }

  /* The shorter time leaves room for the icon of the launch button only. */
  .quick :deep(.label) {
    display: none;
  }
}
</style>
