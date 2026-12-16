<script setup lang="ts">
import { CornerDownRight } from 'lucide-vue-next';
import { computed } from 'vue';
import type { TicketDetail } from '../../../src/core/types';
import { appsByKey } from '../composables/apps';
import { mergesOnApproval } from '../lib/prs';
import ApproveButton from './ApproveButton.vue';
import AskAside from './AskAside.vue';
import CancelButton from './CancelButton.vue';
import EntryComposer from './EntryComposer.vue';
import WakeRing from './WakeRing.vue';

// Validate an agent's work, with a comment or without: what is written leaves with the button clicked, and the
// buttons follow it as it is typed. Nothing written: Approve closes the ticket. Words: Continue gives the ticket
// back to its agent in doing, to do what they say. Where Stripbay merges pull requests on approval, Merge & continue
// is offered next to it: the same, merged first. Cancel gives up on it, and its comment says why. Ask on the side
// has a copy of the agent answer them as a question, and changes nothing: the review goes on. It waits there greyed
// until there are words to ask.
// `leave`: approving or cancelling settles the ticket, and ends the visit of its page.
// A ticket reviewed hours after it was handed over has no agent listening anymore: a comment sent with Continue
// or Merge & continue wakes the session that worked on it last, and those two are ringed. Cancel wakes nobody.
const props = defineProps<{ ticket: TicketDetail; leave?: () => Promise<void> }>();

const PLACEHOLDER = 'Approve it as is, or tell the agent what to do next.';

const merges = computed(() => mergesOnApproval(props.ticket, appsByKey.value.get(props.ticket.app)));
</script>

<template>
  <EntryComposer
    :ticket-id="ticket.id"
    submit-label="Continue"
    :placeholder="PLACEHOLDER"
    then="doing"
    :rows="2"
    :agent-of="ticket"
  >
    <template #actions="{ take, canSend, written, wakes }">
      <CancelButton :ticket="ticket" :take="take" class="cancel" @cancelled="leave?.()" />
      <AskAside :ticket-id="ticket.id" :sessions="ticket.sessions" :take="take" icon />
      <WakeRing v-if="written" :wakes="wakes" class="continue">
        <button type="submit" class="btn btn-sm" :disabled="!canSend">
          <CornerDownRight />
          Continue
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

/* Takes the place Ask on the side glides out of (place.ts), once it is free: no sooner, or it would cover it. */
.continue {
  animation: continue-in 160ms ease-in 100ms backwards;
}

@keyframes continue-in {
  from {
    opacity: 0;
  }
}
</style>
