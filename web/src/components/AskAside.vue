<script setup lang="ts">
import { MessageSquareDashed } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import { requestRefresh } from '../composables/live';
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
// `icon`: among buttons that wear one.
const props = defineProps<{
  ticketId: string;
  sessions: TicketSession[];
  take: () => WrittenComment | null;
  icon?: boolean;
}>();

const goToAside = useAsides();
const asked = computed(() => props.sessions[0] ?? null);
const asking = ref(false);
const words = computed(() => props.take());
const hint = computed(() => {
  const copy = asked.value ? `A copy of ${sessionLabel(asked.value)}` : 'A copy of the agent';
  return `${copy} answers in the timeline, from what it knows. The agent itself is told nothing, and the ticket stays as it is.`;
});
const reason = computed(() => (words.value?.files.length ? 'A side question takes no file: remove it first.' : null));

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
    <button type="button" class="btn btn-sm" :disabled="!words || reason !== null || asking" @click="ask">
      <MessageSquareDashed v-if="icon" />
      Ask on the side
    </button>
  </WhyDisabled>
</template>
