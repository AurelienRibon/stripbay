<script setup lang="ts">
import { computed } from 'vue';
import type { TicketDetail, TicketEvent } from '../../../src/core/types';
import EntryComposer from '../components/EntryComposer.vue';
import { terminal } from '../composables/terminal';
import OpenTerminal from './OpenTerminal.vue';
import { terminalBlocker } from './session-actions';

// How the owner ends a request. He tells the agent he did it, that it may go ahead, or why not: Send stays off
// until he writes it, the agent cannot tell these apart from silence. Or he opens the session that made it in a
// terminal to allow it there, and the agent closes its request itself. A request of a call auto mode refused takes
// his verdict instead: Allow lets that very call through.
const props = defineProps<{
  ticket: Pick<TicketDetail, 'id' | 'status' | 'sessions' | 'events'>;
  request: TicketEvent;
}>();

const session = computed(
  () => props.ticket.sessions.find((candidate) => candidate.sessionId === props.request.sessionId) ?? null,
);
</script>

<script lang="ts">
const SEND_HINT = 'Tell the agent: done on your side, go ahead, or no and why.';
const VERDICT_HINT = 'A word for the agent, if you have one. Allow lets this very call through, for this agent only.';
</script>

<template>
  <EntryComposer
    :ticket-id="ticket.id"
    :handles="request.id"
    :submit-label="request.denied ? 'Allow' : 'Send'"
    :refuse-label="request.denied ? 'Refuse' : undefined"
    :placeholder="request.denied ? VERDICT_HINT : SEND_HINT"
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
