<script setup lang="ts">
import { Check, Copy } from 'lucide-vue-next';
import { ref } from 'vue';
import { showToast } from '../composables/toast';

// Copies `text`; the icon turns into a check for a moment to confirm.
const props = defineProps<{ text: string; label?: string; title?: string }>();

const copied = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.text);
  } catch {
    showToast('Could not copy: the browser refused clipboard access.', 'error');
    return;
  }
  copied.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => (copied.value = false), 1400);
}
</script>

<template>
  <button
    type="button"
    :class="['btn', 'btn-sm', label ? 'btn-ghost copy-label' : 'btn-ghost btn-icon']"
    :title="title ?? 'Copy'"
    @click="copy"
  >
    <Check v-if="copied" class="done" />
    <Copy v-else />
    <span v-if="label">{{ copied ? 'Copied' : label }}</span>
  </button>
</template>

<style scoped>
.done {
  color: var(--green);
}

.copy-label {
  justify-content: flex-start;
}
</style>
