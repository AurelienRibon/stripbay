<script setup lang="ts">
import type { TicketDetail } from '../../../src/core/types';
import EntryComposer from './EntryComposer.vue';

// The owner's answer to the agent's question on a blocked ticket: it reopens the ticket as todo, and wakes the
// agent when none listens. Under the question in the banner and in the timeline, one draft for both.
defineProps<{ ticket: TicketDetail }>();
</script>

<template>
  <EntryComposer
    :ticket-id="ticket.id"
    submit-label="Answer"
    placeholder="Your answer. The ticket goes back to todo so an agent can pick it up."
    then="todo"
    require-text
    :rows="2"
    :agent-of="ticket"
  />
</template>
