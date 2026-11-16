<script setup lang="ts">
import { Play } from 'lucide-vue-next';
import { ref } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import { requestRefresh } from '../composables/live';
import { attempt, showTicketToast } from '../composables/toast';
import { resumeAgent } from '../lib/api';

// Gets a session going again in the background, in one click: it listens again and carries on where it
// stopped. Claude Code takes a few seconds to wake it up.
const props = defineProps<{ session: TicketSession }>();

const resuming = ref(false);

async function resume(): Promise<void> {
  resuming.value = true;
  const resumed = await attempt(() => resumeAgent(props.session.ticketId, props.session.sessionId));
  resuming.value = false;
  if (!resumed) return;
  showTicketToast(props.session.ticketId, 'agent resumed');
  requestRefresh();
}
</script>

<template>
  <button
    type="button"
    class="btn btn-ghost btn-sm"
    title="Wake this agent up in the background: it listens again and carries on where it stopped"
    :disabled="resuming"
    @click="resume"
  >
    <Play />
    {{ resuming ? 'Resuming…' : 'Resume agent' }}
  </button>
</template>
