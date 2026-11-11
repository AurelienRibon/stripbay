<script setup lang="ts">
import { computed } from 'vue';
import { renderMarkdown } from '../lib/markdown';

// Sanitised markdown. With `interactive`, task checkboxes emit `toggle-task` with their source line.
const props = defineProps<{ source: string; interactive?: boolean; small?: boolean }>();
const emit = defineEmits<{ 'toggle-task': [line: number] }>();

const html = computed(() => renderMarkdown(props.source, { interactive: props.interactive }));

function onClick(event: MouseEvent): void {
  const target = event.target;
  if (!props.interactive || !(target instanceof HTMLInputElement) || target.dataset.taskLine === undefined) return;
  event.preventDefault();
  emit('toggle-task', Number(target.dataset.taskLine));
}
</script>

<template>
  <div :class="['prose', { 'prose-sm': small }]" @click="onClick" v-html="html" />
</template>
