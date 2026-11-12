<script setup lang="ts">
import { ChevronRight, GitMerge } from 'lucide-vue-next';
import { ref } from 'vue';
import type { TicketStatus, TicketSummary } from '../../../src/core/types';
import StatusIcon from '../components/StatusIcon.vue';
import TicketRow from '../components/TicketRow.vue';
import type { Flashes } from '../composables/flashes';

// A titled block of rows. Collapsible groups (closed tickets) start folded.
const props = defineProps<{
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

// Two identical animations: switching from one to the other replays the flash on a row already flashing.
function flashClass(id: string): string | undefined {
  const round = props.flashing?.get(id);
  return round === undefined ? undefined : `flash-${round % 2}`;
}
</script>

<script lang="ts">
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
      <GitMerge v-if="icon === 'merging'" class="merging tone-violet" />
      <StatusIcon v-else :status="icon" />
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

/* Blinks three times, then fades: a row that just appeared or changed, easy to spot in a long list. */
.flash-0 {
  animation: flash-0 2.6s ease-out;
}

.flash-1 {
  animation: flash-1 2.6s ease-out;
}

@keyframes flash-0 {
  0%,
  22%,
  44% {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  11%,
  33% {
    background: transparent;
  }
}

@keyframes flash-1 {
  0%,
  22%,
  44% {
    background: color-mix(in srgb, var(--accent) 18%, transparent);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  11%,
  33% {
    background: transparent;
  }
}
</style>
