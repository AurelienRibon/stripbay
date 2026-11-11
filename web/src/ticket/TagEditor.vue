<script setup lang="ts">
import { Plus, X } from 'lucide-vue-next';
import { nextTick, ref } from 'vue';

// Tags as removable chips, plus an inline field to add one (Enter adds, Esc closes).
const props = defineProps<{ tags: string[] }>();
const emit = defineEmits<{ save: [tags: string[]] }>();

const adding = ref(false);
const draft = ref('');
const field = ref<HTMLInputElement>();

function startAdding(): void {
  adding.value = true;
  draft.value = '';
  void nextTick(() => field.value?.focus());
}

function add(): void {
  const tag = draft.value.trim();
  draft.value = '';
  if (tag && !props.tags.includes(tag)) emit('save', [...props.tags, tag]);
}

function close(): void {
  add();
  adding.value = false;
}

function remove(tag: string): void {
  emit(
    'save',
    props.tags.filter((candidate) => candidate !== tag),
  );
}
</script>

<template>
  <span v-for="tag in tags" :key="tag" class="tag removable">
    {{ tag }}
    <button type="button" :aria-label="`Remove the tag ${tag}`" @click="remove(tag)"><X /></button>
  </span>
  <input
    v-if="adding"
    ref="field"
    v-model="draft"
    class="new-tag"
    placeholder="Tag"
    aria-label="New tag"
    @keydown.enter.prevent="add"
    @keydown.esc.prevent.stop="adding = false"
    @blur="close"
  />
  <button v-else type="button" class="add" @click="startAdding"><Plus />Tag</button>
</template>

<style scoped>
.removable {
  height: 26px;
  padding: 0 4px 0 10px;
  font-size: var(--text-sm);
}

.removable button {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--ink-3);
  cursor: pointer;
  opacity: 0.55;
  transition: opacity 120ms var(--ease-out);
}

.removable:hover button,
.removable button:focus-visible {
  opacity: 1;
}

.removable button:hover {
  background: color-mix(in srgb, var(--ink) 10%, transparent);
  color: var(--ink);
}

.removable svg {
  width: 12px;
  height: 12px;
}

.new-tag {
  width: 110px;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--accent);
  border-radius: 999px;
  background: var(--surface);
  font-size: var(--text-sm);
  outline: none;
}

.add {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px 0 7px;
  border: 1px dashed var(--line-strong);
  border-radius: 999px;
  background: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}

.add:hover {
  border-style: solid;
  color: var(--ink);
}

.add svg {
  width: 13px;
  height: 13px;
}
</style>
