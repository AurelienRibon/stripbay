<script setup lang="ts">
import { CircleStop } from 'lucide-vue-next';
import { ref } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import WhyDisabled from '../components/WhyDisabled.vue';
import { requestRefresh } from '../composables/live';
import { attempt, showTicketToast } from '../composables/toast';
import { stopAgent } from '../lib/api';
import { sessionLabel } from './sessions';

// Stops a background session, after a confirmation: an agent launched by mistake, or gone astray.
const props = defineProps<{ session: TicketSession; blocked: string | null }>();

const confirming = ref(false);
const stopping = ref(false);

async function stop(): Promise<void> {
  stopping.value = true;
  const stopped = await attempt(() => stopAgent(props.session.ticketId, props.session.sessionId));
  stopping.value = false;
  if (!stopped) return;
  confirming.value = false;
  showTicketToast(props.session.ticketId, 'agent stopped');
  requestRefresh();
}
</script>

<template>
  <WhyDisabled
    hint="Ends its background process. Its conversation is kept. A ticket it holds goes back to todo."
    :reason="blocked"
  >
    <button type="button" class="btn btn-ghost btn-sm stop" :disabled="blocked !== null" @click="confirming = true">
      <CircleStop />
      Stop agent
    </button>
  </WhyDisabled>

  <ConfirmDialog
    :open="confirming"
    title="Stop this agent?"
    confirm-label="Stop agent"
    :busy="stopping"
    @confirm="stop"
    @cancel="confirming = false"
  >
    {{ sessionLabel(session) }} stops where it is. Its conversation is kept: resuming it takes it up again.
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
