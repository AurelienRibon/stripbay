<script setup lang="ts">
import { Pencil, Plus, X } from 'lucide-vue-next';
import { computed } from 'vue';
import type { App } from '../../../src/core/types';
import OptionMenu from '../components/OptionMenu.vue';
import TagChip from '../components/TagChip.vue';
import { tagColor } from '../composables/apps';
import { useOverlay } from '../composables/overlay';

// The ticket's tags as removable chips, and a menu to add one of the other tags of its app: the app settings
// are the only place tags are made, the menu ends on a way there. An app without tags offers to set them up there.
const props = defineProps<{ tags: string[]; app: App }>();
const emit = defineEmits<{ save: [tags: string[]] }>();

const appSettings = useOverlay('edit-app');
const others = computed(() =>
  props.app.tags.filter((tag) => !props.tags.includes(tag.name)).map((tag) => ({ value: tag.name, label: tag.name })),
);

function add(tag: string): void {
  emit('save', [...props.tags, tag]);
}

function remove(tag: string): void {
  emit(
    'save',
    props.tags.filter((candidate) => candidate !== tag),
  );
}
</script>

<template>
  <TagChip v-for="tag in tags" :key="tag" :name="tag" :color="tagColor(app, tag)" class="removable">
    <button type="button" :aria-label="`Remove the tag ${tag}`" @click="remove(tag)"><X /></button>
  </TagChip>
  <OptionMenu
    v-if="app.tags.length"
    :options="others"
    :model-value="null"
    label="Add a tag"
    action="Edit tags"
    @select="add"
    @action="appSettings.open(app.key)"
  >
    <template #trigger>
      <span class="add"><Plus />Tag</span>
    </template>
    <template #option="{ value }">
      <span class="swatch" :style="{ background: tagColor(app, value) }" />
    </template>
    <template #action-icon><Pencil /></template>
  </OptionMenu>
  <button v-else type="button" class="add" @click="appSettings.open(app.key)"><Plus />Set up tags</button>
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
  margin-left: 2px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: inherit;
  cursor: pointer;
  opacity: 0.55;
  transition: opacity 120ms var(--ease-out);
}

.removable:hover button,
.removable button:focus-visible {
  opacity: 1;
}

.removable button:hover {
  background: color-mix(in srgb, currentColor 14%, transparent);
}

.removable svg {
  width: 12px;
  height: 12px;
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

.swatch {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}
</style>
