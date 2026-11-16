<script setup lang="ts">
import { Play } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import type { Ticket } from '../../../src/core/types';
import { requestRefresh } from '../composables/live';
import { endLaunch, isLaunching, startLaunch } from '../composables/launches';
import { attempt, showTicketToast } from '../composables/toast';
import { storeChoice, storedChoice } from '../lib/agent-choice';
import { launchAgent } from '../lib/api';
import AgentSetup from './AgentSetup.vue';

// Starts a Claude Code agent on the ticket, on the model and at the effort set here: the card says all of
// what will run. The choice is kept for the next ticket.
// `leave`: launching ends the visit of where the card is shown (the ticket's page, the popover of the list).
const props = defineProps<{ ticket: Pick<Ticket, 'id' | 'pendingAgent'>; leave: () => void | Promise<void> }>();

const choice = ref(storedChoice());
// While the request runs (the list's button shows it, the card being gone by then), and while the agent chosen
// with the new ticket waits for its rewrite.
const launching = computed(() => isLaunching(props.ticket.id) || props.ticket.pendingAgent !== null);

watch(choice, storeChoice);

async function launch(): Promise<void> {
  const { id } = props.ticket;
  const options = { ...choice.value };
  startLaunch(id);
  await props.leave();
  const launched = await attempt(() => launchAgent(id, options));
  endLaunch(id, launched !== null);
  if (!launched) return;
  showTicketToast(id, 'agent launched');
  requestRefresh();
}
</script>

<template>
  <AgentSetup v-model="choice" :input-id="`effort-${ticket.id}`">
    <button type="button" class="btn btn-primary launch" :disabled="launching" @click="launch">
      <Play />
      {{ launching ? 'Launching…' : 'Launch agent' }}
    </button>
  </AgentSetup>
</template>

<style scoped>
.launch {
  align-self: stretch;
}
</style>
