<script setup lang="ts">
import { Hourglass } from 'lucide-vue-next';
import { computed } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';
import RelTime from '../components/RelTime.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { appsByKey } from '../composables/apps';

// A ticket waiting on someone else, in two lines: the ticket and since when it waits, then what it waits for.
const props = defineProps<{ ticket: TicketSummary }>();

const app = computed(() => appsByKey.value.get(props.ticket.app));
</script>

<template>
  <div class="row">
    <div class="line">
      <StatusIcon :status="ticket.status" />
      <AppDot v-if="app" :color="app.color" :size="8" />
      <span class="id num">{{ ticket.id }}</span>
      <RouterLink :to="`/t/${ticket.id}`" class="title truncate" data-nav>{{ ticket.title }}</RouterLink>
      <RelTime :at="ticket.waiting?.since ?? ticket.updatedAt" class="time" />
    </div>
    <div class="line last">
      <Hourglass class="hourglass" aria-hidden="true" />
      <span v-if="ticket.waiting?.reason" class="truncate">{{ ticket.waiting.reason }}</span>
      <span v-else class="none">No reason given</span>
    </div>
  </div>
</template>

<style scoped>
.row {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 11px 16px 12px;
}

.row + .row {
  border-top: 1px solid var(--line);
}

.row:hover {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.row:has(.title:focus-visible) {
  background: var(--accent-soft);
}

.line {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.id {
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

.title {
  flex: 1;
  font-weight: 600;
}

.title:focus-visible {
  outline: none;
}

.title::after {
  content: '';
  position: absolute;
  inset: 0;
}

.time {
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.last {
  gap: 7px;
  padding-left: 26px;
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.hourglass {
  flex: none;
  width: 13px;
  height: 13px;
  color: var(--teal);
}

.none {
  color: var(--ink-4);
  font-style: italic;
}
</style>
