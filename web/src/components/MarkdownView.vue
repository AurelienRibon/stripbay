<script setup lang="ts">
import { computed, ref } from 'vue';
import { useCodeCopy } from '../composables/codeCopy';
import { refSourcesOf, useRefLinks } from '../composables/refLinks';
import { renderMarkdown } from '../lib/markdown';

// Sanitised markdown, ticket ids linked to their page, showing the ticket's title and state on hover. Event ids
// (e2651) link to their place on their ticket, and show what the event says on hover. Written on a ticket
// (`ticketId`), #12 links to the pull request 12 of its app's repository. Any link to a pull request shows what
// GitHub says of it on hover. Each code block has a copy button at its top right. With `interactive`, task
// checkboxes emit `toggle-task` with their source line. `typed` text (a prompt) keeps its line breaks and indents.
const props = defineProps<{
  source: string;
  ticketId?: string;
  interactive?: boolean;
  typed?: boolean;
  small?: boolean;
}>();
const emit = defineEmits<{ 'toggle-task': [line: number] }>();

const root = ref<HTMLDivElement>();

const html = computed(() =>
  renderMarkdown(props.source, {
    interactive: props.interactive,
    typed: props.typed,
    refs: refSourcesOf(props.ticketId),
  }),
);

const { followLink, showTip, hideTip } = useRefLinks(root, html);
useCodeCopy(root, html);

function onClick(event: MouseEvent): void {
  if (event.target instanceof HTMLInputElement) toggleTask(event, event.target);
  else followLink(event);
}

function toggleTask(event: MouseEvent, box: HTMLInputElement): void {
  if (!props.interactive || box.dataset.taskLine === undefined) return;
  event.preventDefault();
  emit('toggle-task', Number(box.dataset.taskLine));
}
</script>

<template>
  <div
    ref="root"
    :class="['prose', { 'prose-sm': small }]"
    @click="onClick"
    @mouseover="showTip"
    @focusin="showTip"
    @mouseout="hideTip"
    @focusout="hideTip"
    v-html="html"
  />
</template>
