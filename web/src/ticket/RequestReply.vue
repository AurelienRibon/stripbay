<script setup lang="ts">
import { computed } from 'vue';
import type { TicketDetail, TicketEvent } from '../../../src/core/types';
import EntryComposer from '../components/EntryComposer.vue';
import { terminal } from '../composables/terminal';
import OpenTerminal from './OpenTerminal.vue';
import { terminalBlocker } from './session-actions';

// How the owner ends a request. He did it, or says why not: Done, with a word for the agent or none. Or he
// opens the session that made it in a terminal to allow it there, and the agent closes its request itself.
const props = defineProps<{ ticket: Pick<TicketDetail, 'id' | 'status' | 'sessions'>; request: TicketEvent }>();

const session = computed(
  () => props.ticket.sessions.find((candidate) => candidate.sessionId === props.request.sessionId) ?? null,
);
</script>

<template>
  <EntryComposer
    :ticket-id="ticket.id"
    :handles="request.id"
    submit-label="Done"
    placeholder="A word for the agent, if you have one. Done lowers its hand."
    :rows="2"
    :agent-of="ticket"
  >
    <template #extra>
      <OpenTerminal
        v-if="session"
        :session="session"
        :app="terminal.data.value?.chosen ?? null"
        :blocked="terminalBlocker(session, terminal.data.value)"
      />
    </template>
  </EntryComposer>
</template>
