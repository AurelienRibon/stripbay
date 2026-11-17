<script setup lang="ts">
import { Paperclip } from 'lucide-vue-next';
import { ref } from 'vue';
import { vTooltip } from '../composables/tooltip';

// Opens the file picker. `compact` leaves the icon alone, where room is short.
defineProps<{ compact?: boolean }>();
const emit = defineEmits<{ pick: [files: FileList] }>();

const picker = ref<HTMLInputElement>();

function onPick(): void {
  const input = picker.value;
  if (!input?.files) return;
  emit('pick', input.files);
  input.value = ''; // the same file can be picked again
}
</script>

<template>
  <button
    type="button"
    :class="['btn btn-ghost btn-sm', { 'btn-icon': compact }]"
    v-tooltip="compact ? 'Attach files' : undefined"
    :aria-label="compact ? 'Attach files' : undefined"
    @click="picker?.click()"
  >
    <Paperclip />
    <template v-if="!compact">Attach</template>
  </button>
  <input ref="picker" type="file" multiple hidden @change="onPick" />
</template>
