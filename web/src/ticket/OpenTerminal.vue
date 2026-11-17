<script setup lang="ts">
import { SquareTerminal } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { TERMINAL_APP_NAMES, type TerminalApp, type TicketSession } from '../../../src/core/types';
import WhyDisabled from '../components/WhyDisabled.vue';
import { attempt } from '../composables/toast';
import { openTerminal } from '../lib/api';

// Opens the session's conversation in the terminal chosen in Settings, in its folder: the resume command, in one
// click. Unlike Resume in background, it tells the agent nothing: the conversation waits for the owner.
// `app` is null until the settings load, or where Docket opens no terminal.
const props = defineProps<{ session: TicketSession; app: TerminalApp | null; blocked: string | null }>();

const name = computed(() => (props.app ? TERMINAL_APP_NAMES[props.app] : 'a terminal'));
const opening = ref(false);

async function open(): Promise<void> {
  opening.value = true;
  await attempt(() => openTerminal(props.session.ticketId, props.session.sessionId));
  opening.value = false;
}
</script>

<template>
  <WhyDisabled
    :hint="`Opens this conversation in ${name}, in its folder. It waits for you there: the agent and the ticket stay as they are.`"
    :reason="blocked"
  >
    <button type="button" class="btn btn-ghost btn-sm" :disabled="blocked !== null || opening" @click="open">
      <SquareTerminal />
      {{ opening ? `Opening ${name}…` : `Open in ${name}` }}
    </button>
  </WhyDisabled>
</template>
