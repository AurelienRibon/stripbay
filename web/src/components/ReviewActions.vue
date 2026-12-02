<script setup lang="ts">
import { Undo2 } from 'lucide-vue-next';
import { computed } from 'vue';
import type { TicketDetail } from '../../../src/core/types';
import { appsByKey } from '../composables/apps';
import { mergesOnApproval } from '../lib/prs';
import ApproveButton from './ApproveButton.vue';
import CancelButton from './CancelButton.vue';
import EntryComposer from './EntryComposer.vue';
import WakeRing from './WakeRing.vue';

// Validate an agent's work, with a comment or without: what is written leaves with the button clicked, and the
// buttons follow it as it is typed. Nothing written: Approve closes the ticket. Words: Send back gives the ticket
// back to its agent in doing, to do what they say. Where Docket merges pull requests on approval, Merge & follow up
// is offered next to it: merged first, then the agent does what the comment says next (deploy it, check it
// starts). Merging nothing, it would do what Send back does. Cancel gives up on it, and its comment says why.
// `leave`: approving or cancelling settles the ticket, and ends the visit of its page.
// A ticket reviewed hours after it was handed over has no agent listening anymore: a comment sent with Approve
// or Send back wakes the session that worked on it last, and those two are ringed. Cancel wakes nobody.
const props = defineProps<{ ticket: TicketDetail; leave?: () => Promise<void> }>();

const PLACEHOLDER = 'Approve it as is, or tell the agent what to do next.';

const merges = computed(() => mergesOnApproval(props.ticket, appsByKey.value.get(props.ticket.app)));
</script>

<template>
  <EntryComposer
    :ticket-id="ticket.id"
    submit-label="Send back"
    :placeholder="PLACEHOLDER"
    then="doing"
    :rows="2"
    :agent-of="ticket"
  >
    <template #actions="{ take, canSend, written, wakes }">
      <CancelButton :ticket="ticket" :take="take" class="cancel" @cancelled="leave?.()" />
      <WakeRing v-if="written" :wakes="wakes">
        <button type="submit" class="btn btn-sm" :disabled="!canSend">
          <Undo2 />
          Send back
        </button>
      </WakeRing>
      <ApproveButton
        v-if="!written || merges"
        :ticket="ticket"
        :leave="leave"
        :take="take"
        :wakes="wakes"
        :follow-up="written"
      />
    </template>
  </EntryComposer>
</template>

<style scoped>
/* Away from Approve: giving up is never one slip of the mouse away from shipping. */
.cancel {
  margin-right: auto;
}
</style>
