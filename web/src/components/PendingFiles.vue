<script setup lang="ts">
import { Paperclip, X } from 'lucide-vue-next';
import type { PendingFile } from '../composables/attachments';
import { formatBytes } from '../lib/format';

// The files about to be sent with a ticket, a description or a comment, each removable.
defineProps<{ items: PendingFile[] }>();
const emit = defineEmits<{ remove: [item: PendingFile] }>();
</script>

<template>
  <ul v-if="items.length" class="files">
    <li v-for="item in items" :key="item.id" class="file">
      <img v-if="item.preview" :src="item.preview" alt="" class="thumb" />
      <Paperclip v-else class="clip" />
      <span class="name truncate">{{ item.file.name }}</span>
      <span class="size num">{{ formatBytes(item.file.size) }}</span>
      <button
        type="button"
        class="btn btn-ghost btn-sm btn-icon"
        :aria-label="`Remove ${item.file.name}`"
        @click="emit('remove', item)"
      >
        <X />
      </button>
    </li>
  </ul>
</template>

<style scoped>
.files {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.file {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 3px 4px 3px 3px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  font-size: var(--text-sm);
}

.thumb {
  width: 40px;
  height: 28px;
  border-radius: 3px;
  object-fit: cover;
}

.clip {
  width: 14px;
  height: 14px;
  margin: 0 6px;
  color: var(--ink-3);
}

.name {
  flex: 1;
}

.size {
  color: var(--ink-3);
}
</style>
