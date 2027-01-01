<script setup lang="ts">
import { MessageSquareDashed } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import { claudeBlocker } from '../composables/claudeLogin';
import { requestRefresh } from '../composables/live';
import { usePlaceGlide } from '../composables/place';
import { attempt } from '../composables/toast';
import { askAside } from '../lib/api';
import type { WrittenComment } from '../lib/entry';
import { useAsides } from '../ticket/asides';
import { sessionLabel } from '../ticket/sessions';
import WhyDisabled from './WhyDisabled.vue';

// Asks what is written in a composer as a side question to the agent of the ticket: a copy of its session answers
// in the timeline, from what that session knows. The agent itself is told nothing and the ticket stays as it is,
// unlike the other buttons of the composer. `take`: what is written, null when nothing is.
// Shows on the page of a ticket only, where the answer comes, and when a session worked on it: the last one answers.
// Greyed while nothing is written, it stays in sight: its tooltip tells what it is for before the first question.
// The buttons that come and go beside it with the first word push it: it glides to its place.
// `icon`: among buttons that wear one. In a bar too narrow for them all, the icon then stands for it alone.
const props = defineProps<{
  ticketId: string;
  sessions: TicketSession[];
  take: () => WrittenComment | null;
  icon?: boolean;
}>();

const LABEL = 'Ask on the side';

const goToAside = useAsides();
const asked = computed(() => props.sessions[0] ?? null);
const asking = ref(false);
const button = ref<HTMLButtonElement>();
const words = computed(() => props.take());
const hint = computed(() => {
  const copy = asked.value ? `a copy of ${sessionLabel(asked.value)}` : 'a copy of the agent';
  return `Asks what you wrote as a side question: ${copy} answers in the timeline, from what it knows. The agent itself is told nothing, and the ticket stays as it is.`;
});
const reason = computed(() => {
  if (claudeBlocker.value) return claudeBlocker.value;
  if (!words.value) return 'Write your question first.';
  return words.value.files.length ? 'A side question takes no file: remove it first.' : null;
});

usePlaceGlide(button, () => words.value !== null);

async function ask(): Promise<void> {
  const question = words.value;
  if (!question || asking.value) return;
  asking.value = true;
  const { title, body } = question.entry;
  const posted = await attempt(() => askAside(props.ticketId, { title, body }));
  asking.value = false;
  if (!posted) return;
  question.sent();
  requestRefresh();
  goToAside?.();
}
</script>

<template>
  <WhyDisabled v-if="goToAside && asked" :hint="hint" :reason="reason">
    <button
      ref="button"
      type="button"
      :class="['btn btn-sm', { iconed: icon }]"
      :aria-label="LABEL"
      :disabled="reason !== null || asking"
      @click="ask"
    >
      <MessageSquareDashed v-if="icon" />
      <span class="label">{{ LABEL }}</span>
    </button>
  </WhyDisabled>
</template>

<style scoped>
/* The bar of a composer (EntryComposer.vue) with less room than a review asks for with all its buttons. */
@container composer-bar (max-width: 610px) {
  .iconed .label {
    display: none;
  }
}
</style>
