<script setup lang="ts">
import { Paperclip } from 'lucide-vue-next';
import { ref } from 'vue';
import { vTooltip } from '../composables/tooltip';

// Opens the file picker: the paperclip alone, bordered like the microphone beside it.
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
    class="btn btn-sm btn-icon"
    v-tooltip="'Attach files'"
    aria-label="Attach files"
    @click="picker?.click()"
  >
    <Paperclip />
  </button>
  <input ref="picker" type="file" multiple hidden @change="onPick" />
</template>
