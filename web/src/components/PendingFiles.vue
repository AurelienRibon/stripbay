<script setup lang="ts">
import { Paperclip, X } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { PendingFile } from '../composables/attachments';
import { vTooltip } from '../composables/tooltip';
import { formatBytes } from '../lib/format';
import type { ViewerItem } from '../ticket/media';
import MediaViewer from '../ticket/MediaViewer.vue';

// The files about to be sent with a ticket, a description or a comment: cards side by side, each with a
// preview large enough to tell which capture it is, and removable. A click on a preview opens it whole.
const props = defineProps<{ items: PendingFile[] }>();
const emit = defineEmits<{ remove: [item: PendingFile] }>();

const viewing = ref<string | null>(null);
const images = computed(() => props.items.flatMap(viewerItemOf));

// Images only: the other files have no preview to open.
function viewerItemOf(item: PendingFile): ViewerItem[] {
  if (!item.preview) return [];
  return [
    {
      id: String(item.id),
      url: item.preview,
      name: item.file.name,
      video: false,
      loops: false,
      caption: '',
      step: null,
      file: null,
    },
  ];
}
</script>

<template>
  <ul v-if="items.length" class="files">
    <li v-for="item in items" :key="item.id" class="file">
      <button
        v-if="item.preview"
        type="button"
        class="open"
        :aria-label="`Open ${item.file.name}`"
        @click="viewing = String(item.id)"
      >
        <img :src="item.preview" alt="" class="preview" />
      </button>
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
    <!-- A list holds only its items. -->
    <Teleport to="body">
      <MediaViewer :items="images" :current-id="viewing" @close="viewing = null" @show="viewing = $event" />
    </Teleport>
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
  transition:
    border-color 150ms var(--ease-out),
    box-shadow 150ms var(--ease-out);
}

/* The card lights up as a thumbnail of the ticket does. */
.open {
  display: block;
  padding: 0;
  border: 0;
  background: none;
  cursor: zoom-in;
}

.file:has(.open:hover) {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-md);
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
