<script setup lang="ts">
import { SquareTerminal } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { TERMINAL_APP_NAMES, type TerminalApp, type TicketSession } from '../../../src/core/types';
import WhyDisabled from '../components/WhyDisabled.vue';
import { attempt } from '../composables/toast';
import { openTerminal } from '../lib/api';

// Opens the session's conversation in the terminal chosen in Settings, in its folder, attached to it in the
// background: closing the terminal leaves it running, and a comment still wakes it up. Unlike Resume in background,
// it tells the agent nothing: the conversation waits for the owner.
// `app` is null until the settings load, or where Stripbay opens no terminal. `answer`: the session waits on a
// prompt only the terminal shows, the button stands out to say where to answer it.
const props = defineProps<{
  session: TicketSession;
  app: TerminalApp | null;
  blocked: string | null;
  answer?: boolean;
}>();

const name = computed(() => (props.app ? TERMINAL_APP_NAMES[props.app] : 'a terminal'));
const hint = computed(() =>
  props.answer
    ? `The agent asks you something in its conversation: this opens it in ${name.value}, where you answer.`
    : `Opens this conversation in ${name.value}, where it waits for you. It stays in the background: close the tab, it goes on, and a comment still wakes it up.`,
);
const label = computed(() => {
  if (opening.value) return `Opening ${name.value}…`;
  return props.answer ? `Answer in ${name.value}` : `Open in ${name.value}`;
});
const opening = ref(false);

async function open(): Promise<void> {
  opening.value = true;
  await attempt(() => openTerminal(props.session.ticketId, props.session.sessionId));
  opening.value = false;
}
</script>

<template>
  <WhyDisabled :hint="hint" :reason="blocked">
    <button
      type="button"
      :class="['btn btn-sm', answer ? 'answer' : 'btn-ghost']"
      :disabled="blocked !== null || opening"
      @click="open"
    >
      <SquareTerminal />
      {{ label }}
    </button>
  </WhyDisabled>
</template>

<style scoped>
.answer {
  border-color: var(--amber);
  background: var(--amber);
  color: light-dark(#fff, #211505);
}

.answer:hover {
  background: color-mix(in srgb, var(--amber) 88%, var(--ink));
}
</style>
