<script setup lang="ts">
import { nextTick, ref } from 'vue';

// The ticket title, edited in place: click, type, Enter saves, Esc cancels.
const props = defineProps<{ title: string }>();
const emit = defineEmits<{ save: [title: string] }>();

const editing = ref(false);
const draft = ref('');
const field = ref<HTMLTextAreaElement>();

function edit(): void {
  draft.value = props.title;
  editing.value = true;
  void nextTick(() => {
    field.value?.focus();
    field.value?.select();
  });
}

function save(): void {
  if (!editing.value) return;
  editing.value = false;
  const next = draft.value.replace(/\s+/g, ' ').trim();
  if (next && next !== props.title) emit('save', next);
}

function cancel(): void {
  editing.value = false;
}
</script>

<template>
  <textarea
    v-if="editing"
    ref="field"
    v-model="draft"
    class="title editing"
    rows="1"
    aria-label="Title"
    @keydown.enter.prevent="save"
    @keydown.esc.prevent.stop="cancel"
    @blur="save"
  />
  <h1 v-else class="title" tabindex="0" title="Click to edit" @click="edit" @keydown.enter.prevent="edit">
    {{ title }}
  </h1>
</template>

<style scoped>
.title {
  display: block;
  width: 100%;
  margin: 0 -6px;
  padding: 2px 6px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  font-size: var(--text-3xl);
  font-weight: 650;
  line-height: 1.25;
  letter-spacing: -0.015em;
  text-wrap: pretty;
  cursor: text;
  transition: background-color 150ms var(--ease-out);
}

h1.title:hover {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.editing {
  width: calc(100% + 12px);
  background: var(--surface);
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
  resize: none;
  field-sizing: content;
  outline: none;
}
</style>
