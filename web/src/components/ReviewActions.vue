<script setup lang="ts">
import { Undo2 } from 'lucide-vue-next';
import { ref } from 'vue';
import type { TicketDetail } from '../../../src/core/types';
import { useDraft } from '../composables/drafts';
import ApproveButton from './ApproveButton.vue';
import EntryComposer from './EntryComposer.vue';

// Validate an agent's work: Approve closes the ticket, Send back asks for a comment and reopens it.
const props = defineProps<{ ticket: TicketDetail }>();
defineEmits<{ approved: [] }>();

const SEND_BACK = 'Send back';

// Opens on the composer when a send back was being written; Cancel drops it.
const draft = useDraft(() => props.ticket.id, SEND_BACK);
const sendingBack = ref(draft.value !== '');

function cancel(): void {
  draft.value = '';
  sendingBack.value = false;
}
</script>

<template>
  <div class="review-actions">
    <div v-if="!sendingBack" class="buttons">
      <button type="button" class="btn btn-sm" @click="sendingBack = true">
        <Undo2 />
        Send back
      </button>
      <ApproveButton :ticket="ticket" @approved="$emit('approved')" />
    </div>
    <EntryComposer
      v-else
      :ticket-id="ticket.id"
      :submit-label="SEND_BACK"
      placeholder="What needs to change? The agent reads this when it picks the ticket up again."
      then="todo"
      require-text
      autofocus
      :rows="2"
      @done="sendingBack = false"
    >
      <template #extra>
        <button type="button" class="btn btn-ghost btn-sm" @click="cancel">Cancel</button>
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
