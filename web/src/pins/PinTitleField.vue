<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { givenTitle, ownTitle, pinTitle } from '../../../src/core/pin-rules';
import type { Pin } from '../../../src/core/types';

// The name of a pin, edited in place on its card: Enter or leaving the field saves, Esc cancels. Emptied, it shows
// the name the pin came with, which it gets back. The field stays open with the draft until the save succeeds.
const props = defineProps<{ pin: Pin; save: (title: string) => Promise<boolean> }>();
const emit = defineEmits<{ close: [] }>();

const draft = ref(pinTitle(props.pin));
const saving = ref(false);
const field = ref<HTMLTextAreaElement>();
let closed = false; // a field removed while focused may still report its blur

onMounted(() => {
  field.value?.focus();
  field.value?.select();
});

async function commit(): Promise<void> {
  if (closed || saving.value) return;
  if (givenTitle(props.pin, draft.value) === props.pin.title) return close();
  saving.value = true;
  const saved = await props.save(draft.value);
  saving.value = false;
  if (saved) close();
}

function close(): void {
  closed = true;
  emit('close');
}
</script>

<template>
  <textarea
    ref="field"
    v-model="draft"
    class="field"
    rows="1"
    aria-label="Name of the pin"
    :placeholder="ownTitle(pin)"
    :readonly="saving"
    @keydown.enter.prevent="commit"
    @keydown.esc.prevent.stop="close"
    @blur="commit"
  />
</template>

<style scoped>
.field {
  display: block;
  width: calc(100% + 10px);
  max-height: calc(3 * 1.3em + 4px);
  margin: -2px -5px;
  padding: 1px 4px;
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  background: var(--surface);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--ink);
  font: inherit;
  font-weight: 500;
  line-height: 1.3;
  resize: none;
  field-sizing: content;
  outline: none;
}

.field::placeholder {
  color: var(--ink-3);
  font-weight: 400;
}
</style>
