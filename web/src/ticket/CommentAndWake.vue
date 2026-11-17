<script setup lang="ts">
import { Play } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import { requestRefresh } from '../composables/live';
import { attempt, showTicketToast } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import { resumeAgent } from '../lib/api';
import { postWritten, type WrittenComment } from '../lib/entry';
import { sessionLabel } from './sessions';

// On a ticket no agent listens on: posts the comment being written, then restarts the session that worked on it
// last, in the background. Its claim tells it the comment.
const props = defineProps<{ session: TicketSession; take: () => WrittenComment | null; disabled: boolean }>();

const waking = ref(false);
const hint = computed(
  () =>
    `Posts the comment, then restarts ${sessionLabel(props.session)} in the background to read it. ` +
    'It takes a few seconds, and the agent reads its whole conversation again.',
);

async function wake(): Promise<void> {
  const words = props.take();
  if (!words) return;
  const { ticketId, sessionId } = props.session;
  waking.value = true;
  const resumed = await attempt(async () => {
    await postWritten(ticketId, words);
    return resumeAgent(ticketId, sessionId);
  });
  waking.value = false;
  requestRefresh();
  if (resumed) showTicketToast(ticketId, 'agent resumed');
}
</script>

<template>
  <!-- A disabled button shows no tooltip: the wrapper carries it. -->
  <span class="wake" v-tooltip="hint">
    <button type="button" class="btn btn-sm" :disabled="disabled || waking" @click="wake">
      <Play />
      {{ waking ? 'Waking…' : 'Comment & wake agent' }}
    </button>
  </span>
</template>

<style scoped>
.wake {
  display: inline-flex;
}
</style>
