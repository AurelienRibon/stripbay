<script setup lang="ts">
import { computed, h, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { parseEventRef } from '../../../src/core/event-refs';
import { parsePrUrl } from '../../../src/core/pr-rules';
import { appOfTicketId } from '../composables/apps';
import { visibleTicketPrefixes } from '../composables/privacy';
import { eventBriefs, prBriefs, ticketBriefs } from '../composables/briefs';
import { hideTooltipFor, showTooltipFor, shownTooltip, type TooltipContent } from '../composables/tooltip';
import { renderMarkdown } from '../lib/markdown';
import EventTip from './EventTip.vue';
import PrTip from './PrTip.vue';
import TicketTip from './TicketTip.vue';

// Sanitised markdown, ticket ids linked to their page, showing the ticket's title and state on hover. Event ids
// (e2651) link to their place on their ticket, and show what the event says on hover. Written on a ticket
// (`ticketId`), #12 links to the pull request 12 of its app's repository. Any link to a pull request shows what
// GitHub says of it on hover. With `interactive`, task checkboxes emit `toggle-task` with their source line.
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

// A link inside the app (a ticket id, an event id) navigates without reloading the page. A modified click opens it
// as usual.
function followInAppLink(event: MouseEvent, link: HTMLAnchorElement): void {
  const href = link.getAttribute('href') ?? '';
  const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  if (!href.startsWith('/') || href.startsWith('//') || modified) return;
  event.preventDefault();
  void router.push(href);
}

function onPointerIn(event: Event): void {
  const ref = hoverRefOf(event.target);
  if (!ref) return;
  if (event.type === 'focusin' && !ref.matches(':focus-visible')) return;
  showTooltipFor(ref, refTip(ref));
}

function onPointerOut(event: FocusEvent | MouseEvent): void {
  const ref = hoverRefOf(event.target);
  if (ref && !(event.relatedTarget instanceof Node && ref.contains(event.relatedTarget))) hideTooltipFor(ref);
}

// A ticket id, an event id or a link to a pull request: the references that tell more on hover.
function hoverRefOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const ref = target.closest<HTMLElement>('a.ticket-ref, a.event-ref');
  if (ref) return ref;
  const link = target.closest('a');
  return link && prUrlOf(link) ? link : null;
}

// What a reference shows, asked of the server as the pointer reaches it.
function refTip(ref: HTMLElement): TooltipContent {
  const id = ref.textContent ?? '';
  const eventId = ref.matches('.event-ref') ? parseEventRef(id) : null;
  if (eventId !== null) {
    eventBriefs.load(eventId);
    return () => [h(EventTip, { id: eventId })];
  }
  const prUrl = ref instanceof HTMLAnchorElement ? prUrlOf(ref) : null;
  if (prUrl) {
    prBriefs.load(prUrl);
    return () => [h(PrTip, { url: prUrl })];
  }
  ticketBriefs.load(id);
  return () => [h(TicketTip, { id })];
}

function prUrlOf(link: HTMLAnchorElement): string | null {
  return parsePrUrl(link.getAttribute('href') ?? '')?.url ?? null;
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
