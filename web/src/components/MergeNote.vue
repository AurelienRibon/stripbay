<script setup lang="ts">
import { Check, TriangleAlert } from 'lucide-vue-next';
import { computed } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import { appsByKey } from '../composables/apps';
import { visibleAppOfTicketId } from '../composables/privacy';
import { vTooltip } from '../composables/tooltip';
import { ciRepair, ticketMergeProgress, type Fact } from '../lib/prs';

// Where the merge of an approved ticket stands, in a few words on its row: merging, waiting for what, an agent
// fixing what blocks it, or stuck and why, in red since the owner has to step in. `merged`: it just finished, the row says so before
// it leaves for Closed. Before any merge is in sight, an agent fixing a red CI.
const props = defineProps<{ ticket: TicketSummary; merged?: boolean }>();

const app = computed(() => appsByKey.value.get(props.ticket.app));
const progress = computed(() =>
  props.merged ? MERGED : (ticketMergeProgress(props.ticket, app.value, nameOtherTicket) ?? ciRepair(props.ticket.prs)),
);
</script>

<script lang="ts">
const MERGED: Fact = { label: 'Merged', tone: 'green' };

// A ticket of a hidden private app is not named.
function nameOtherTicket(ticketId: string): string {
  return visibleAppOfTicketId(ticketId) ? ticketId : 'another ticket';
}
</script>

<template>
  <span v-if="progress" :class="['merge-note', `tone-${progress.tone}`]" v-tooltip="progress.label">
    <Check v-if="merged" />
    <TriangleAlert v-else-if="progress.tone === 'red'" />
    <span v-else-if="progress.tone === 'violet' || progress.working" class="pulse" />
    <span class="truncate">{{ progress.label }}</span>
  </span>
</template>

<style scoped>
.merge-note {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 34ch;
  min-width: 0;
  color: var(--tone);
  font-size: var(--text-sm);
  font-weight: 500;
}

.merge-note svg {
  flex: none;
  width: 13px;
  height: 13px;
}

.pulse {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: pulse 1.4s ease-in-out infinite;
}

@keyframes pulse {
  50% {
    opacity: 0.3;
    transform: scale(0.7);
  }
}
</style>
