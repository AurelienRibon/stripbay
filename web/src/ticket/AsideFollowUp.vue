<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { TicketEvent } from '../../../src/core/types';
import DictateButton from '../components/DictateButton.vue';
import { useDictation } from '../composables/dictation';
import { useDraft } from '../composables/drafts';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { followUpAside } from '../lib/api';
import { splitTitle } from '../lib/entry';

// Where the owner writes a follow-up of a side question, under the last answer of its thread (`thread`: the id of
// its first question). Words only: a side question takes no file. What is written stays while the page lives, as
// in any composer, closed or not. Escape or Cancel closes it. Once asked, the words stay in sight until the question
// takes the place of the field, and leave with it.
const props = defineProps<{ ticketId: string; thread: number }>();
const emit = defineEmits<{ asked: [followUp: TicketEvent]; close: [] }>();

const PLACEHOLDER = 'Dig into the answer: a copy of the same session answers, the agent is told nothing.';

const text = useDraft(() => props.ticketId, `follow-up ${props.thread}`);
const field = ref<HTMLTextAreaElement>();
const dictation = useDictation(field);
const sending = ref(false);
const asked = ref(false);
const canSend = computed(() => text.value.trim() !== '' && !sending.value && !asked.value);

// It opens where the owner clicked: in sight already.
onMounted(() => field.value?.focus({ preventScroll: true }));
onUnmounted(() => {
  if (asked.value) text.value = '';
});

async function ask(): Promise<void> {
  if (!canSend.value) return;
  sending.value = true;
  const followUp = await attempt(() => followUpAside(props.thread, splitTitle(text.value)));
  sending.value = false;
  if (!followUp) return;
  asked.value = true;
  emit('asked', followUp);
  requestRefresh();
}
</script>

<template>
  <form class="follow-up" @submit.prevent="ask">
    <textarea
      ref="field"
      v-model="text"
      :readonly="asked"
      class="text"
      rows="2"
      :placeholder="PLACEHOLDER"
      :aria-label="PLACEHOLDER"
      @keydown.meta.enter.prevent="ask"
      @keydown.ctrl.enter.prevent="ask"
      @keydown.esc.prevent.stop="emit('close')"
    />
    <div class="bar">
      <DictateButton :dictation="dictation" />
      <span class="spacer" />
      <button type="button" class="btn btn-sm btn-ghost" @click="emit('close')">Cancel</button>
      <button type="submit" class="btn btn-sm btn-primary" :disabled="!canSend">
        Ask
        <kbd class="on-primary">⌘↵</kbd>
      </button>
    </div>
  </form>
</template>

<style scoped>
.follow-up {
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  background: var(--surface);
  transition:
    border-color 150ms var(--ease-out),
    box-shadow 150ms var(--ease-out);
}

.follow-up:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
}

.text {
  display: block;
  width: 100%;
  max-height: 240px;
  padding: 8px 12px 2px;
  border: 0;
  background: none;
  font-size: var(--text-sm);
  line-height: 1.5;
  resize: none;
  field-sizing: content;
}

.text:focus {
  outline: none;
}

.text::placeholder {
  color: var(--ink-3);
}

.bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 6px 6px 4px;
}

.spacer {
  flex: 1;
}

.on-primary {
  border-color: color-mix(in srgb, var(--on-ink) 30%, transparent);
  background: transparent;
  color: color-mix(in srgb, var(--on-ink) 70%, transparent);
}
</style>
