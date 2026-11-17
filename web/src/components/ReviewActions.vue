<script setup lang="ts">
import { Undo2 } from 'lucide-vue-next';
import type { TicketDetail } from '../../../src/core/types';
import { vTooltip } from '../composables/tooltip';
import ApproveButton from './ApproveButton.vue';
import CancelButton from './CancelButton.vue';
import EntryComposer from './EntryComposer.vue';

// Validate an agent's work, with a comment or without: what is written leaves with the button clicked. Approve
// closes the ticket, and its comment tells the agent what to do next (deploy it, check it starts). Send back
// reopens it and needs one. Cancel gives up on it. `leave`: approving or cancelling settles the ticket, and ends
// the visit of its page.
defineProps<{ ticket: TicketDetail; leave?: () => Promise<void> }>();

const PLACEHOLDER = 'A comment for the agent, if you have one: it leaves with the button you click.';
</script>

<template>
  <EntryComposer :ticket-id="ticket.id" submit-label="Send back" :placeholder="PLACEHOLDER" then="todo" :rows="2">
    <template #actions="{ take, canSend }">
      <CancelButton :ticket="ticket" :take="take" class="cancel" @cancelled="leave?.()" />
      <!-- A disabled button shows no tooltip: the wrapper carries it. -->
      <span class="send-back" v-tooltip="canSend ? undefined : 'Write what needs to change first.'">
        <button type="submit" class="btn btn-sm" :disabled="!canSend">
          <Undo2 />
          Send back
        </button>
      </span>
      <ApproveButton :ticket="ticket" :leave="leave" :take="take" />
    </template>
  </EntryComposer>
</template>

<style scoped>
/* Away from Approve: giving up is never one slip of the mouse away from shipping. */
.cancel {
  margin-right: auto;
}

.send-back {
  display: inline-flex;
}
</style>
