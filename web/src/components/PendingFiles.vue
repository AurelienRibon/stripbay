<script setup lang="ts">
import { Paperclip, X } from 'lucide-vue-next';
import type { PendingFile } from '../composables/attachments';
import { vTooltip } from '../composables/tooltip';
import { formatBytes } from '../lib/format';

// The files about to be sent with a ticket, a description or a comment: cards side by side, each with a
// preview large enough to tell which capture it is, and removable.
defineProps<{ items: PendingFile[] }>();
const emit = defineEmits<{ remove: [item: PendingFile] }>();
</script>

<template>
  <ul v-if="items.length" class="files">
    <li v-for="item in items" :key="item.id" class="file">
      <img v-if="item.preview" :src="item.preview" alt="" class="preview" />
      <span v-else class="preview plain"><Paperclip /></span>
      <span class="meta">
        <span class="name truncate" v-tooltip="item.file.name">{{ item.file.name }}</span>
        <span class="size num">{{ formatBytes(item.file.size) }}</span>
        <button
          type="button"
          class="btn btn-ghost btn-sm btn-icon"
          :aria-label="`Remove ${item.file.name}`"
          @click="emit('remove', item)"
        >
          <X />
        </button>
      </span>
    </li>
  </ul>
</template>

<style scoped>
.files {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.file {
  display: inline-flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  font-size: var(--text-sm);
}

/* As wide as the image at this height, within bounds: a wide capture is cropped, not shrunk. */
.preview {
  display: block;
  width: auto;
  min-width: 150px;
  max-width: 280px;
  height: 104px;
  object-fit: cover;
  object-position: top left;
}

.plain {
  display: grid;
  place-items: center;
  width: 150px;
  color: var(--ink-3);
}

.plain svg {
  width: 20px;
  height: 20px;
}

/* Never wider than the preview above it. */
.meta {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 0;
  min-width: 100%;
  padding: 1px 1px 1px 8px;
  border-top: 1px solid var(--line);
  background: var(--surface);
}

.name {
  flex: 1;
}

.size {
  color: var(--ink-3);
  font-size: var(--text-xs);
}
</style>
