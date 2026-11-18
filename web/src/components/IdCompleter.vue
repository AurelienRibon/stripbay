<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useIdCompletion } from '../composables/idCompletion';
import { dropSpot } from '../lib/id-completion';
import { CLOSED } from '../lib/meta';
import { characterBox } from '../lib/text-field';
import AppDot from './AppDot.vue';
import StatusIcon from './StatusIcon.vue';
import TicketFacts from './TicketFacts.vue';

// The completions of the ticket id being typed in any text field, mounted once: the prefixes of the apps that
// start as typed, then the tickets of the app, newest first, with a bubble beside them that says what the one
// walked to is. It opens under what is typed, in the top layer (a manual popover), and never takes the focus
// from the field.
const props = defineProps<{ appKey: string | null }>(); // the app the page is about

const BUBBLE_GAP = 6; // between the list and the bubble, as in the styles

const { typing, options, active, pick, close } = useIdCompletion(() => props.appKey);
const panel = ref<HTMLDivElement>();
const list = ref<HTMLDivElement>();
const bubble = ref<HTMLDivElement>();

const walkedTo = computed(() => options.value[active.value]?.ticket);

// A modal dialog leaves the rest of the page inert: completing a field of a dialog, the panel is inside it.
const host = computed<HTMLElement>(
  (previous) => typing.value?.field.closest('dialog') ?? (typing.value ? document.body : (previous ?? document.body)),
);

watch([typing, options, active], sync, { flush: 'post' });

onMounted(() => {
  window.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', place);
  document.addEventListener('pointerdown', onPointerDown, true);
});
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll, { capture: true });
  window.removeEventListener('resize', place);
  document.removeEventListener('pointerdown', onPointerDown, true);
});

function sync(): void {
  const element = panel.value;
  if (!element) return;
  const open = element.matches(':popover-open');
  if (!options.value.length) {
    if (open) element.hidePopover();
    return;
  }
  if (!open) element.showPopover();
  place();
  const walked = element.querySelector('[aria-selected="true"]');
  walked?.scrollIntoView({ block: 'nearest' });
  if (walked) levelBubble(walked);
}

function place(): void {
  const element = panel.value;
  const current = typing.value;
  if (!element || !current || !element.matches(':popover-open')) return;
  const spot = dropSpot(
    characterBox(current.field, current.step.start),
    { width: element.offsetWidth + bubbleRoom(), height: element.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
  );
  element.dataset.side = spot.side;
  element.style.top = `${spot.top}px`;
  element.style.left = `${spot.left}px`;
}

// The bubble stands level with the option it tells about, within the height of the list. Taller than the list,
// it grows away from the line being typed.
function levelBubble(walked: Element): void {
  if (!bubble.value || !list.value) return;
  const span = list.value.getBoundingClientRect();
  const level = Math.min(walked.getBoundingClientRect().top, span.bottom - bubble.value.offsetHeight);
  const top = panel.value?.dataset.side === 'above' ? level : Math.max(span.top, level);
  bubble.value.style.translate = `0 ${top - span.top}px`;
}

// The bubble hangs beside the list, out of its box: the panel is as wide as both.
function bubbleRoom(): number {
  return bubble.value ? BUBBLE_GAP + bubble.value.offsetWidth : 0;
}

// The page or the field scrolls: the panel follows what is typed. Its own list scrolling moves nothing.
function onScroll(event: Event): void {
  if (!isInside(event.target)) place();
}

// A click in the field moves the caret away from what was being completed.
function onPointerDown(event: PointerEvent): void {
  if (!isInside(event.target)) close();
}

function isInside(target: EventTarget | null): boolean {
  return target instanceof Node && panel.value !== undefined && panel.value.contains(target);
}
</script>

<template>
  <Teleport :to="host">
    <!-- The press that picks an option leaves the focus, and the caret, in the field. -->
    <div ref="panel" popover="manual" class="completer" @mousedown.prevent>
      <div ref="list" class="options" role="listbox" aria-label="Ticket ids">
        <button
          v-for="(option, index) in options"
          :key="option.text"
          type="button"
          role="option"
          tabindex="-1"
          :aria-selected="index === active"
          :class="['option', { active: index === active, closed: option.ticket && CLOSED.has(option.ticket.status) }]"
          @mousemove="active = index"
          @click="pick(option)"
        >
          <StatusIcon v-if="option.ticket" :status="option.ticket.status" />
          <AppDot v-else :color="option.app.color" />
          <span class="id num">{{ option.text }}</span>
          <span v-if="!option.ticket" class="name">{{ option.app.name }}</span>
        </button>
      </div>
      <div v-if="walkedTo" ref="bubble" class="bubble"><TicketFacts :brief="walkedTo" /></div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Two cards side by side, nothing around them. */
.completer {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  overflow: visible;
  transition: opacity 120ms var(--ease-out);
}

.completer:popover-open {
  display: flex;
}

@starting-style {
  .completer:popover-open {
    opacity: 0;
  }
}

.options {
  flex: none;
  min-width: 132px;
  max-height: 236px;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-lg);
}

.option {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 28px;
  padding: 0 10px 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--ink);
  font-size: var(--text-sm);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}

.option.active {
  background: var(--surface-2);
}

.id {
  font-weight: 550;
}

.option.closed .id,
.name {
  color: var(--ink-3);
}

/* The same bubble as a tooltip's: the page's ink. Out of the flow, it never makes the panel taller than its list. */
.bubble {
  position: absolute;
  top: 0;
  left: 100%;
  margin-left: 6px;
  width: max-content;
  max-width: 280px;
  padding: 7px 9px;
  border-radius: var(--radius-sm);
  background: var(--ink);
  color: var(--canvas);
  font-size: var(--text-xs);
  font-weight: 500;
  line-height: 1.4;
  box-shadow: var(--shadow-md);
}
</style>
