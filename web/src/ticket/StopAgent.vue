<script setup lang="ts">
import { CircleStop } from 'lucide-vue-next';
import { ref } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { requestRefresh } from '../composables/live';
import { attempt, showToast } from '../composables/toast';
import { stopAgent } from '../lib/api';
import { sessionLabel } from './sessions';

// Stops a background session, after a confirmation: an agent launched by mistake, or gone astray.
const props = defineProps<{ session: TicketSession }>();

const confirming = ref(false);
const stopping = ref(false);

async function stop(): Promise<void> {
  stopping.value = true;
  const stopped = await attempt(() => stopAgent(props.session.ticketId, props.session.sessionId));
  stopping.value = false;
  if (!stopped) return;
  confirming.value = false;
  showToast(`Agent stopped on ${props.session.ticketId}`);
  requestRefresh();
}
</script>

<template>
  <button type="button" class="btn btn-ghost btn-sm stop" title="Stop this agent" @click="confirming = true">
    <CircleStop />
    Stop agent
  </button>

  <ConfirmDialog
    :open="confirming"
    title="Stop this agent?"
    confirm-label="Stop agent"
    :busy="stopping"
    @confirm="stop"
    @cancel="confirming = false"
  >
    {{ sessionLabel(session) }} stops where it is. Its conversation is kept: the resume command takes it up again.
    <template v-if="session.claimed">{{ session.ticketId }} goes back to todo.</template>
  </ConfirmDialog>
</template>

<style scoped>
.stop {
  color: var(--ink-3);
}

.stop:hover {
  background: var(--red-soft);
  color: var(--red);
}
</style>
