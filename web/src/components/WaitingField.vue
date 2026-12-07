<script setup lang="ts">
import { Hourglass } from 'lucide-vue-next';
import { onMounted, ref } from 'vue';
import { WAITING_REASON_MAX } from '../../../src/core/types';

// One line to say what a ticket set aside waits for, where its reason then shows. Enter keeps it, even empty,
// Escape or a click elsewhere gives up. `busy`: what was typed is being saved.
const props = defineProps<{ reason: string; busy: boolean }>();
const emit = defineEmits<{ save: [reason: string]; cancel: [] }>();

const text = ref(props.reason);
const input = ref<HTMLInputElement>();

onMounted(() => {
  input.value?.focus();
  input.value?.select();
});

function cancel(): void {
  if (!props.busy) emit('cancel');
}
</script>

<template>
  <label class="field">
    <Hourglass />
    <input
      ref="input"
      v-model="text"
      :maxlength="WAITING_REASON_MAX"
      :disabled="busy"
      placeholder="What does it wait for? (optional)"
      aria-label="What it waits for"
      @keydown.enter.prevent="emit('save', text)"
      @keydown.esc.prevent.stop="cancel"
      @blur="cancel"
    />
    <kbd>↵</kbd>
    <kbd>esc</kbd>
  </label>
</template>

<style scoped>
.field {
  position: relative;
  z-index: 1; /* above the stretched link of the row */
  display: flex;
  align-items: center;
  gap: 8px;
  height: 26px;
  margin-top: -7px;
  padding: 0 8px 0 10px;
  border: 1.5px solid var(--teal);
  border-radius: 7px;
  background: var(--surface);
  box-shadow: 0 0 0 3px var(--teal-soft);
}

.field svg {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--teal);
}

input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: none;
  color: var(--ink);
  font-size: var(--text-sm);
}

input:focus {
  outline: none;
}

input::placeholder {
  color: var(--ink-4);
}

kbd {
  flex: none;
  padding: 1px 6px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-xs);
  color: var(--ink-3);
  font-family: inherit;
  font-size: var(--text-xs);
}
</style>
