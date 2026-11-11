<script setup lang="ts">
import { Check, Undo2 } from 'lucide-vue-next';
import { ref } from 'vue';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { updateTicket } from '../lib/api';
import EntryComposer from './EntryComposer.vue';

// Validate an agent's work: Approve closes the ticket, Send back asks for a comment and reopens it.
const props = defineProps<{ ticketId: string }>();

const sendingBack = ref(false);
const approving = ref(false);

async function approve(): Promise<void> {
  approving.value = true;
  const done = await attempt(() => updateTicket(props.ticketId, { status: 'done' }));
  approving.value = false;
  if (done) requestRefresh();
}
</script>

<template>
  <div class="review-actions">
    <div v-if="!sendingBack" class="buttons">
      <button type="button" class="btn btn-sm" @click="sendingBack = true">
        <Undo2 />
        Send back
      </button>
      <button type="button" class="btn btn-sm btn-approve" :disabled="approving" @click="approve">
        <Check />
        Approve
      </button>
    </div>
    <EntryComposer
      v-else
      :ticket-id="ticketId"
      submit-label="Send back"
      placeholder="What needs to change? The agent reads this when it picks the ticket up again."
      then="todo"
      require-text
      autofocus
      :rows="2"
      @done="sendingBack = false"
    >
      <template #extra>
        <button type="button" class="btn btn-ghost btn-sm" @click="sendingBack = false">Cancel</button>
      </template>
    </EntryComposer>
  </div>
</template>

<style scoped>
.buttons {
  display: flex;
  justify-content: flex-end;
  gap: var(--s2);
}
</style>
