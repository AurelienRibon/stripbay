<script setup lang="ts">
import { Undo2 } from 'lucide-vue-next';
import { computed } from 'vue';
import type { TicketDetail } from '../../../src/core/types';
import { vTooltip } from '../composables/tooltip';
import { sessionToWake } from '../ticket/sessions';
import ApproveButton from './ApproveButton.vue';
import CancelButton from './CancelButton.vue';
import EntryComposer from './EntryComposer.vue';

// Validate an agent's work, with a comment or without: what is written leaves with the button clicked. Approve
// closes the ticket. With a comment it turns to Merge & follow up: the work is approved, and the agent does what
// the comment says next (deploy it, check it starts), the ticket in doing until it hands it back. Send back
// needs one too, and gives the ticket back to its agent in doing: the same, without the merge. Cancel gives up on it, and its comment says why. `leave`: approving or cancelling
// settles the ticket, and ends the visit of its page.
// A ticket reviewed hours after it was handed over has no agent listening anymore: a comment sent with Approve
// or Send back wakes the session that worked on it last. Cancel wakes nobody.
const props = defineProps<{ ticket: TicketDetail; leave?: () => Promise<void> }>();

const PLACEHOLDER = 'A comment for the agent, if you have one: it leaves with the button you click.';

const toWake = computed(() => sessionToWake(props.ticket));
</script>

<template>
  <EntryComposer
    :ticket-id="ticket.id"
    submit-label="Send back"
    :placeholder="PLACEHOLDER"
    then="doing"
    :rows="2"
    :agent-of="ticket"
    wakes-with="a comment sent with Approve or Send back"
  >
    <template #actions="{ take, canSend }">
      <CancelButton :ticket="ticket" :take="take" class="cancel" @cancelled="leave?.()" />
      <!-- A disabled button shows no tooltip: the wrapper carries it. -->
      <span class="send-back" v-tooltip="canSend ? undefined : 'Write what needs to change first.'">
        <button type="submit" class="btn btn-sm" :disabled="!canSend">
          <Undo2 />
          Send back
        </button>
      </span>
      <ApproveButton :ticket="ticket" :leave="leave" :take="take" :wakes="toWake" :follow-up="canSend" />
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
