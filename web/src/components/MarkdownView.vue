<script setup lang="ts">
import { computed, h, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { appOfTicketId } from '../composables/apps';
import { visibleTicketPrefixes } from '../composables/privacy';
import { loadTicketBrief } from '../composables/ticketBriefs';
import { hideTooltipFor, showTooltipFor, shownTooltip } from '../composables/tooltip';
import { renderMarkdown } from '../lib/markdown';
import TicketTip from './TicketTip.vue';

// Sanitised markdown, ticket ids linked to their page, showing the ticket's title and state on hover. Written on a
// ticket (`ticketId`), #12 links to the pull request 12 of its app's repository. With `interactive`, task checkboxes
// emit `toggle-task` with their source line. `typed` text (a prompt) keeps its line breaks and indents.
const props = defineProps<{
  source: string;
  ticketId?: string;
  interactive?: boolean;
  typed?: boolean;
  small?: boolean;
}>();
const emit = defineEmits<{ 'toggle-task': [line: number] }>();

const router = useRouter();
const root = ref<HTMLDivElement>();

const pullsUrl = computed(() => (props.ticketId && appOfTicketId(props.ticketId)?.pullsUrl) || null);

const html = computed(() =>
  renderMarkdown(props.source, {
    interactive: props.interactive,
    typed: props.typed,
    refs: { ticketPrefixes: visibleTicketPrefixes.value, pullsUrl: pullsUrl.value },
  }),
);

// The links are replaced along with the text: a tooltip shown for one would stay behind.
watch(html, hideOwnTooltip);
onBeforeUnmount(hideOwnTooltip);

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

function onPointerIn(event: Event): void {
  const link = ticketRefOf(event.target);
  if (!link) return;
  if (event.type === 'focusin' && !link.matches(':focus-visible')) return;
  const id = link.textContent ?? '';
  loadTicketBrief(id);
  showTooltipFor(link, () => [h(TicketTip, { id })]);
}

function onPointerOut(event: FocusEvent | MouseEvent): void {
  const link = ticketRefOf(event.target);
  if (link && !(event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) hideTooltipFor(link);
}

function ticketRefOf(target: EventTarget | null): HTMLAnchorElement | null {
  return target instanceof Element ? target.closest<HTMLAnchorElement>('a.ticket-ref') : null;
}

function hideOwnTooltip(): void {
  const anchor = shownTooltip.value?.anchor;
  if (anchor && root.value?.contains(anchor)) hideTooltipFor(anchor);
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
    @mouseover="onPointerIn"
    @focusin="onPointerIn"
    @mouseout="onPointerOut"
    @focusout="onPointerOut"
    v-html="html"
  />
</template>
