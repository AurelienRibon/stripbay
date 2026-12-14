<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { KEYS, keyTip } from '../composables/keyTip';
import { vTooltip } from '../composables/tooltip';
import { injectNonBreakingSpaces } from '../lib/format';

// The ticket title, edited in place: click, type, Enter saves, Esc cancels. The field stays open with
// the draft until the save succeeds. `still`, it takes no part in the page transitions: the title of a ticket beside
// its list, where the row of the list is the one that flies.
const props = defineProps<{ title: string; save: (title: string) => Promise<boolean>; still?: boolean }>();

const EDIT_TIP = keyTip([{ keys: [KEYS.click], action: 'Edit the title' }]);

const editing = ref(false);
const saving = ref(false);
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

async function commit(): Promise<void> {
  if (!editing.value || saving.value) return;
  const next = draft.value.replace(/\s+/g, ' ').trim();
  if (!next || next === props.title) {
    editing.value = false;
    return;
  }
  saving.value = true;
  const saved = await props.save(next);
  saving.value = false;
  if (saved) editing.value = false;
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
    :readonly="saving"
    @keydown.enter.prevent="commit"
    @keydown.esc.prevent.stop="cancel"
    @blur="commit"
  />
  <h1 v-else class="title" tabindex="0" v-tooltip="EDIT_TIP" @click="edit" @keydown.enter.prevent="edit">
    <span :class="['text', { flies: !still }]">{{ injectNonBreakingSpaces(title) }}</span>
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
  font-weight: var(--title-weight);
  line-height: 1.25;
  letter-spacing: var(--title-tracking);
  text-wrap: pretty;
  cursor: text;
  transition: background-color 150ms var(--ease-out);
}

h1.title:hover {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

/* As wide as its words: the title of a list row flies into it as a page transition (pageTransition.ts), and back.
   From one ticket to another it goes with the page: two titles morphed into each other read as both at once. */
.text {
  display: inline-block;
}

:root[data-page-transition='open'] .flies,
:root[data-page-transition='close'] .flies {
  view-transition-name: ticket-title;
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
