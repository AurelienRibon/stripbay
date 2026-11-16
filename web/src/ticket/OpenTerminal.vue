<script setup lang="ts">
import { SquareTerminal } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { TERMINAL_APP_NAMES, type TerminalApp, type TicketSession } from '../../../src/core/types';
import { attempt } from '../composables/toast';
import { openTerminal } from '../lib/api';

// Resumes the session in the terminal chosen in Settings, in its folder: the resume command, in one click.
const props = defineProps<{ session: TicketSession; app: TerminalApp }>();

const name = computed(() => TERMINAL_APP_NAMES[props.app]);
const opening = ref(false);

async function open(): Promise<void> {
  opening.value = true;
  await attempt(() => openTerminal(props.session.ticketId, props.session.sessionId));
  opening.value = false;
}
</script>

<template>
  <button
    type="button"
    class="btn btn-ghost btn-sm"
    :title="`Resume this session in ${name}, in its folder`"
    :disabled="opening"
    @click="open"
  >
    <SquareTerminal />
    {{ opening ? `Opening ${name}…` : `Open in ${name}` }}
  </button>
</template>
