<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next';
import { ref } from 'vue';
import type { TicketStatus, TicketSummary } from '../../../src/core/types';
import StatusIcon from '../components/StatusIcon.vue';
import TicketRow from '../components/TicketRow.vue';

// A titled block of rows. Collapsible groups (closed tickets) start folded.
const props = defineProps<{
  label: string;
  icon: TicketStatus;
  tickets: TicketSummary[];
  collapsible?: boolean;
  fresh?: string | null;
}>();

const open = ref(!props.collapsible);

function toggle(): void {
  if (props.collapsible) open.value = !open.value;
}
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
      <StatusIcon :status="icon" />
      <span class="label">{{ label }}</span>
      <span class="count num">{{ tickets.length }}</span>
    </component>
    <div v-if="open || !collapsible" class="rows">
      <TicketRow v-for="ticket in tickets" :key="ticket.id" :ticket="ticket" :class="{ fresh: ticket.id === fresh }" />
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

.fresh {
  animation: fresh 2.4s var(--ease-out);
}

@keyframes fresh {
  from {
    background: var(--accent-soft);
  }
}
</style>
