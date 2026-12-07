<script setup lang="ts">
import { Hourglass } from 'lucide-vue-next';
import { computed } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import { now, relativeTime } from '../lib/time';
import FoldLine from './FoldLine.vue';
import { onOthersShown } from './state';
import WaitingRow from './WaitingRow.vue';

// The tickets the owner set aside as waiting on someone else, out of Needs you, folded below it: how many and
// since when in sight, what each waits for a click away. The one waiting the longest first, the one to chase.
const props = defineProps<{ tickets: TicketSummary[] }>();

const sorted = computed(() => props.tickets.toSorted((a, b) => sinceOf(a).localeCompare(sinceOf(b))));
const oldest = computed(() => sorted.value[0]);

function sinceOf(ticket: TicketSummary): string {
  return ticket.waiting?.since ?? ticket.updatedAt;
}
</script>

<template>
  <FoldLine :open="onOthersShown" class="fold" @toggle="onOthersShown = !onOthersShown">
    <Hourglass class="hourglass" aria-hidden="true" />
    <span class="count num">{{ tickets.length }} waiting on others</span>
    <span v-if="oldest" class="num">the oldest since {{ relativeTime(sinceOf(oldest), now) }}</span>
  </FoldLine>
  <div v-if="onOthersShown" class="panel">
    <WaitingRow v-for="ticket in sorted" :key="ticket.id" :ticket="ticket" />
  </div>
</template>

<style scoped>
.fold {
  margin-top: var(--s3);
}

.hourglass {
  flex: none;
  width: 15px;
  height: 15px;
  color: var(--teal);
}

.count {
  color: var(--ink-2);
  font-weight: 600;
}

.panel {
  margin-top: var(--s2);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}
</style>
