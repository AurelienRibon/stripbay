<script setup lang="ts">
import { Pencil, Tag } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { inAppOrder } from '../../../src/core/tag-rules';
import type { App, TicketSummary } from '../../../src/core/types';
import { tagColor } from '../composables/apps';
import { requestRefresh } from '../composables/live';
import { useOverlay } from '../composables/overlay';
import { attempt } from '../composables/toast';
import { updateTicket } from '../lib/api';
import OptionMenu from './OptionMenu.vue';
import TagChip from './TagChip.vue';

// The tags of a ticket in its row, a click away from a checklist of the tags of its app: each pick adds or
// removes one, and the row shows the result as it goes. Saved as the menu closes, in one change of the timeline.
// A ticket without tags offers the checklist on a faint icon, there while its row is pointed at.
const props = defineProps<{ ticket: TicketSummary; app: App }>();
defineExpose({ open: () => menu.value?.show() });

const menu = ref<{ show(): void }>(); // OptionMenu is generic: InstanceType cannot type it
const appSettings = useOverlay('edit-app');
const options = computed(() => props.app.tags.map((tag) => ({ value: tag.name, label: tag.name })));
// The tags picked in the menu, until the list brings them back saved.
const picked = ref<string[] | null>(null);
const shown = computed(() => picked.value ?? props.ticket.tags);

watch(
  () => props.ticket.tags.join(),
  () => (picked.value = null),
);

function toggle(tag: string): void {
  const next = shown.value.includes(tag) ? shown.value.filter((name) => name !== tag) : [...shown.value, tag];
  picked.value = inAppOrder(next, props.app.tags);
}

async function save(): Promise<void> {
  const tags = picked.value;
  if (!tags) return;
  if (tags.join() === props.ticket.tags.join()) picked.value = null;
  else if (await attempt(() => updateTicket(props.ticket.id, { tags }))) requestRefresh();
  else picked.value = null;
}
</script>

<template>
  <OptionMenu
    ref="menu"
    :options="options"
    :model-value="null"
    :checked="shown"
    label="Edit tags"
    action="Manage the tags of the app"
    @select="toggle"
    @close="save"
    @action="appSettings.open(app.key)"
  >
    <template #trigger>
      <span v-if="shown.length" class="chips">
        <TagChip v-for="tag in shown.slice(0, 3)" :key="tag" :name="tag" :color="tagColor(app, tag)" />
      </span>
      <span v-else class="tag-ghost"><Tag /></span>
    </template>
    <template #option="{ value }">
      <span class="swatch" :style="{ background: tagColor(app, value) }" />
    </template>
    <template #action-icon><Pencil /></template>
  </OptionMenu>
</template>

<style scoped>
/* A ring around the chips says they open the menu. */
.chips {
  display: inline-flex;
  gap: 6px;
  padding: 2px;
  margin: -2px;
  border-radius: 999px;
  transition: box-shadow 120ms var(--ease-out);
}

.chips:hover,
[aria-expanded='true'] > .chips {
  box-shadow: 0 0 0 1px var(--line-strong);
}

/* Shown by the row while it is pointed at (TicketRow), and while its menu is open. */
.tag-ghost {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  color: var(--ink-3);
  opacity: 0;
  transition: opacity 120ms var(--ease-out);
}

[aria-expanded='true'] > .tag-ghost,
:focus-visible > .tag-ghost {
  opacity: 1;
}

.tag-ghost:hover {
  background: color-mix(in srgb, var(--ink) 6%, transparent);
  color: var(--ink);
}

.tag-ghost svg {
  width: 13px;
  height: 13px;
}

.swatch {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}
</style>
