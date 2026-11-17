<script setup lang="ts">
import { Play } from 'lucide-vue-next';
import { ref } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import WhyDisabled from '../components/WhyDisabled.vue';
import { requestRefresh } from '../composables/live';
import { attempt, showTicketToast } from '../composables/toast';
import { resumeAgent } from '../lib/api';

// Gets a session going again in the background, in one click: it listens again and carries on where it
// stopped. Claude Code takes a few seconds to wake it up.
const props = defineProps<{ session: TicketSession; blocked: string | null }>();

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
  <WhyDisabled
    hint="Restarts it in the background, told to claim its tickets again: it carries on where it stopped and hears your comments."
    :reason="blocked"
  >
    <button type="button" class="btn btn-ghost btn-sm" :disabled="blocked !== null || resuming" @click="resume">
      <Play />
      {{ resuming ? 'Resuming…' : 'Resume in background' }}
    </button>
  </WhyDisabled>
</template>
