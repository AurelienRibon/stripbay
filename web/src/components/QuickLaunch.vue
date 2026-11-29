<script setup lang="ts">
import { LoaderCircle, Play } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted } from 'vue';
import type { Ticket } from '../../../src/core/types';
import { forgetLaunched, isLaunching } from '../composables/launches';
import { vTooltip } from '../composables/tooltip';
import AgentLauncher from '../ticket/AgentLauncher.vue';
import CardPopover from './CardPopover.vue';

// Launches an agent from the list, without opening the ticket: the launcher of the ticket's page, in a card on
// the button. Launching closes it at once: the button turns into a spinner while the agent starts, then the list
// shows the ticket move to Doing. It spins as well for a launch from the ticket's page, which comes back to the
// list as the agent starts, and while the agent chosen with a new ticket waits for its rewrite. On a scheduled ticket,
// the card says when its agent starts, and changes it.
const props = defineProps<{ ticket: Pick<Ticket, 'id' | 'pendingAgent' | 'startAt'> }>();

const launching = computed(
  () => isLaunching(props.ticket.id) || (props.ticket.pendingAgent !== null && props.ticket.startAt === null),
);

onMounted(() => forgetLaunched(props.ticket.id));
onBeforeUnmount(() => forgetLaunched(props.ticket.id));
</script>

<template>
  <CardPopover :class="['quick-launch', { launching }]" :label="`Launch an agent on ${ticket.id}`">
    <template #trigger="{ open, toggle }">
      <button
        type="button"
        :class="['btn', 'btn-sm', { open }]"
        aria-haspopup="dialog"
        :aria-expanded="open"
        :disabled="launching"
        v-tooltip="open ? undefined : 'Launch an agent on this ticket'"
        @click="toggle"
      >
        <span class="icons"><Play class="play" /><LoaderCircle class="spinner" /></span>
        <span class="label"
          >Launch<span class="suffix"><span>ing…</span></span></span
        >
      </button>
    </template>
    <template #default="{ close }">
      <AgentLauncher :ticket="ticket" :leave="close" />
    </template>
  </CardPopover>
</template>

<style scoped>
.btn.open {
  background: var(--surface-2);
}

/* Launching: the play icon turns into a spinner and "Launch" grows into "Launching…", to its exact width. */
.launching .btn:disabled {
  opacity: 1;
}

.icons {
  display: grid;
}

.icons svg {
  grid-area: 1 / 1;
  transition:
    opacity 180ms var(--ease-out),
    scale 180ms var(--ease-out);
}

.spinner,
.launching .play {
  opacity: 0;
  scale: 0.4;
}

.launching .spinner {
  opacity: 1;
  scale: 1;
  color: var(--accent);
  animation: spin 900ms linear infinite;
}

.suffix {
  display: inline-grid;
  grid-template-columns: 0fr;
  vertical-align: bottom;
  transition: grid-template-columns 220ms var(--ease-out);
}

.suffix > span {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.launching .suffix {
  grid-template-columns: 1fr;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
