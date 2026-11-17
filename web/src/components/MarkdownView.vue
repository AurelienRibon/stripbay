<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { appOfTicketId } from '../composables/apps';
import { visibleTicketPrefixes } from '../composables/privacy';
import { renderMarkdown } from '../lib/markdown';

// Sanitised markdown, ticket ids linked to their page. Written on a ticket (`ticketId`), #12 links to the pull
// request 12 of its app's repository. With `interactive`, task checkboxes emit `toggle-task` with their source line.
// `typed` text (a prompt) keeps its line breaks and indents.
const props = defineProps<{
  source: string;
  ticketId?: string;
  interactive?: boolean;
  typed?: boolean;
  small?: boolean;
}>();
const emit = defineEmits<{ 'toggle-task': [line: number] }>();

const router = useRouter();

const pullsUrl = computed(() => (props.ticketId && appOfTicketId(props.ticketId)?.pullsUrl) || null);

const html = computed(() =>
  renderMarkdown(props.source, {
    interactive: props.interactive,
    typed: props.typed,
    refs: { ticketPrefixes: visibleTicketPrefixes.value, pullsUrl: pullsUrl.value },
  }),
);

function onClick(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const link = target.closest('a');
  if (link) followInAppLink(event, link);
  else if (target instanceof HTMLInputElement) toggleTask(event, target);
}

// A link inside the app (a ticket id) navigates without reloading the page. A modified click opens it as usual.
function followInAppLink(event: MouseEvent, link: HTMLAnchorElement): void {
  const href = link.getAttribute('href') ?? '';
  const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  if (!href.startsWith('/') || href.startsWith('//') || modified) return;
  event.preventDefault();
  void router.push(href);
}

function toggleTask(event: MouseEvent, box: HTMLInputElement): void {
  if (!props.interactive || box.dataset.taskLine === undefined) return;
  event.preventDefault();
  emit('toggle-task', Number(box.dataset.taskLine));
}
</script>

<template>
  <div :class="['prose', { 'prose-sm': small }]" @click="onClick" v-html="html" />
</template>
