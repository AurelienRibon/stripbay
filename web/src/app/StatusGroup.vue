<script setup lang="ts">
import { ChevronRight, GitMerge } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { TicketStatus, TicketSummary } from '../../../src/core/types';
import StatusIcon from '../components/StatusIcon.vue';
import TicketRow from '../components/TicketRow.vue';
import type { Flashes } from '../composables/flashes';

// A titled block of rows. Collapsible groups (closed tickets) start folded.
const props = defineProps<{
  groupKey: string;
  label: string;
  icon: GroupIcon;
  tickets: TicketSummary[];
  collapsible?: boolean;
  flashing?: Flashes;
}>();

const open = ref(!props.collapsible);

function toggle(): void {
  if (props.collapsible) open.value = !open.value;
}

function flashClass(id: string): string | undefined {
  return roundClass('flash', props.flashing?.rows.get(id));
}

const pingClass = computed(() => roundClass('ping', props.flashing?.groups.get(props.groupKey)));
</script>

<script lang="ts">
// Two identical animations: switching from one to the other replays it on an element still animating.
function roundClass(name: string, round: number | undefined): string | undefined {
  return round === undefined ? undefined : `${name}-${round % 2}`;
}

// merging: approved tickets whose pull requests Docket has not merged yet.
export type GroupIcon = TicketStatus | 'merging';
</script>

<template>
  <section class="group">
    <component
      :is="collapsible ? 'button' : 'h2'"
      :type="collapsible ? 'button' : undefined"
      :class="['head', { toggle: collapsible }]"
      :aria-expanded="collapsible ? open : undefined"
      @click="toggle"
    >
      <ChevronRight v-if="collapsible" :class="['chevron', { open }]" />
      <span :class="['icon', pingClass]">
        <GitMerge v-if="icon === 'merging'" class="merging tone-violet" />
        <StatusIcon v-else :status="icon" />
      </span>
      <span class="label">{{ label }}</span>
      <span class="count num">{{ tickets.length }}</span>
    </component>
    <div v-if="open || !collapsible" class="rows">
      <TicketRow v-for="ticket in tickets" :key="ticket.id" :ticket="ticket" :class="flashClass(ticket.id)" />
    </div>
  </section>
</template>

<style scoped>
.group + .group {
  margin-top: var(--s6);
}

.head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  margin: 0 0 2px;
  padding: 0 8px 0 13px;
  border: 0;
  background: none;
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--ink);
}

.toggle {
  padding-left: 0;
  border-radius: var(--radius-sm);
  cursor: pointer;
  color: var(--ink-2);
}

.toggle:hover {
  color: var(--ink);
}

.chevron {
  width: 14px;
  height: 14px;
  margin: 0 -1px 0 0;
  color: var(--ink-3);
  transition: transform 150ms var(--ease-out);
}

.chevron.open {
  transform: rotate(90deg);
}

.count {
  color: var(--ink-3);
  font-weight: 500;
}

.rows {
  display: flex;
  flex-direction: column;
}

.merging {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--tone);
}

/* One flash that fades slowly: a row that just appeared or changed, easy to spot in a long list. */
.flash-0 {
  animation: flash-0 1.8s ease-in;
}

.flash-1 {
  animation: flash-1 1.8s ease-in;
}

@keyframes flash-0 {
  from {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    box-shadow: inset 3px 0 0 var(--accent);
  }
}

@keyframes flash-1 {
  from {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    box-shadow: inset 3px 0 0 var(--accent);
  }
}

/* A ring spreads from the icon of a group a ticket just landed in, folded or not. */
.icon {
  position: relative;
  display: inline-flex;
}

.icon::after {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: 50%;
  border: 1.5px solid var(--accent);
  opacity: 0;
  pointer-events: none;
}

.ping-0 > :first-child {
  animation: ping-bump-0 1.2s var(--ease-out);
}

.ping-1 > :first-child {
  animation: ping-bump-1 1.2s var(--ease-out);
}

.ping-0::after {
  animation: ping-ring-0 1.2s var(--ease-out);
}

.ping-1::after {
  animation: ping-ring-1 1.2s var(--ease-out);
}

@keyframes ping-bump-0 {
  20% {
    transform: scale(1.35);
  }
}

@keyframes ping-bump-1 {
  20% {
    transform: scale(1.35);
  }
}

@keyframes ping-ring-0 {
  from {
    opacity: 0.9;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(2.6);
  }
}

@keyframes ping-ring-1 {
  from {
    opacity: 0.9;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(2.6);
  }
}
</style>
