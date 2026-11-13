<script setup lang="ts">
import { X } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { retagApp } from '../../../src/core/tag-rules';
import type { AppTag, TagEdit } from '../../../src/core/types';

// The tags of an app, each in the color it has or will get: typing over one renames it, the cross removes it,
// the last field adds one. `current`: the tags the app has now, whose colors the edits keep.
const tags = defineModel<TagEdit[]>({ required: true });
const props = defineProps<{ current: AppTag[] }>();

const draft = ref('');
const colors = computed(
  () => new Map(retagApp(props.current, tags.value).tags.map((tag) => [tag.name, tag.color] as const)),
);

function colorOf(name: string): string | undefined {
  return colors.value.get(name.trim().toLowerCase());
}

function rename(index: number, event: Event): void {
  if (!(event.target instanceof HTMLInputElement)) return;
  const name = event.target.value;
  tags.value = tags.value.map((tag, at) => (at === index ? { ...tag, name } : tag));
}

function remove(index: number): void {
  tags.value = tags.value.filter((_, at) => at !== index);
}

function add(): void {
  const name = draft.value.trim().toLowerCase();
  draft.value = '';
  if (name && !tags.value.some((tag) => tag.name === name)) tags.value = [...tags.value, { name }];
}
</script>

<template>
  <div class="tags">
    <span
      v-for="(tag, index) in tags"
      :key="index"
      :class="['tag', 'editable', { colored: colorOf(tag.name) }]"
      :style="{ '--tag': colorOf(tag.name) }"
    >
      <input
        :value="tag.name"
        :size="Math.max(tag.name.length, 2)"
        :aria-label="`Rename the tag ${tag.from ?? tag.name}`"
        spellcheck="false"
        @input="rename(index, $event)"
        @keydown.enter.prevent
      />
      <button type="button" :aria-label="`Remove the tag ${tag.name}`" @click="remove(index)"><X /></button>
    </span>
    <input
      v-model="draft"
      class="new"
      placeholder="New tag"
      aria-label="New tag"
      spellcheck="false"
      @keydown.enter.prevent="add"
      @blur="add"
    />
  </div>
</template>

<style scoped>
.tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.editable {
  height: 26px;
  padding: 0 4px 0 10px;
  font-size: var(--text-sm);
}

.editable input {
  field-sizing: content;
  min-width: 1ch;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  outline: none;
}

.editable:focus-within {
  box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--tag, var(--ink)) 60%, transparent);
}

.editable button {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  margin-left: 2px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: inherit;
  cursor: pointer;
  opacity: 0.55;
}

.editable button:hover {
  background: color-mix(in srgb, currentColor 14%, transparent);
  opacity: 1;
}

.editable svg {
  width: 12px;
  height: 12px;
}

.new {
  width: 96px;
  height: 26px;
  padding: 0 10px;
  border: 1px dashed var(--line-strong);
  border-radius: 999px;
  background: none;
  color: var(--ink);
  font-size: var(--text-sm);
  outline: none;
}

.new:focus {
  border: 1px solid var(--accent);
}
</style>
