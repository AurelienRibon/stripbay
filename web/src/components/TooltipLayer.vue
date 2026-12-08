<script setup lang="ts">
import { nextTick, onMounted, ref, shallowRef, useId, watch, type VNode } from 'vue';
import {
  hideTooltip,
  leaveTooltipBubble,
  setTooltipBubble,
  shownTooltip,
  type ShownTooltip,
  type TooltipContent,
} from '../composables/tooltip';
import { tooltipSpot } from '../lib/tooltip-spot';

// The bubble of every tooltip, mounted once: its caret points at the element it is shown for. It sits in the
// top layer (a manual popover), so dialogs and overflow never hide it, and goes away on scroll, which would
// leave it behind. Its content may change while it shows ("Copied"): it moves to stay centred. Interactive, it takes
// the pointer, and holds buttons.
const id = useId();
const tip = ref<HTMLDivElement>();
// What it says: kept while it fades out.
const content = shallowRef<TooltipContent>('');
const interactive = shallowRef(false);

watch(shownTooltip, async (shown, previous) => {
  previous?.anchor.removeAttribute('aria-describedby');
  if (!shown) return close();
  content.value = shown.content;
  interactive.value = shown.interactive;
  shown.anchor.setAttribute('aria-describedby', id);
  open();
  await nextTick();
  place(shown);
});

onMounted(() => {
  if (!tip.value) return;
  setTooltipBubble(tip.value);
  new ResizeObserver(() => shownTooltip.value && place(shownTooltip.value)).observe(tip.value);
});

// Renders the slot of the component that asked, in the bubble.
const SlotContent = (props: { render: () => VNode[] }) => props.render();

function open(): void {
  if (tip.value?.matches(':popover-open')) return;
  tip.value?.showPopover();
  window.addEventListener('scroll', hideTooltip, { capture: true, passive: true });
}

function close(): void {
  window.removeEventListener('scroll', hideTooltip, { capture: true });
  if (tip.value?.matches(':popover-open')) tip.value.hidePopover();
}

function place(shown: ShownTooltip): void {
  const el = tip.value;
  if (!el || !el.matches(':popover-open')) return;
  const spot = tooltipSpot(
    shown.anchor.getBoundingClientRect(),
    { width: el.offsetWidth, height: el.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
    shown.side,
  );
  el.dataset.side = spot.side;
  el.style.top = `${spot.top}px`;
  el.style.left = `${spot.left}px`;
  el.style.setProperty('--caret', `${spot.caret}px`);
}
</script>

<template>
  <div
    :id="id"
    ref="tip"
    popover="manual"
    role="tooltip"
    :class="['tooltip', { interactive }]"
    @mouseleave="leaveTooltipBubble"
  >
    <template v-if="typeof content === 'string'">{{ content }}</template>
    <SlotContent v-else :render="content" />
  </div>
</template>

<style scoped>
.tooltip {
  --shift: 3px;
  --caret-size: 5px;
  position: fixed;
  overflow: visible;
  inset: auto;
  margin: 0;
  max-width: 280px;
  padding: 4px 8px;
  border: 0;
  border-radius: var(--radius-xs);
  background: var(--ink);
  color: var(--canvas);
  font-size: var(--text-xs);
  font-weight: 500;
  line-height: 1.4;
  white-space: pre-line;
  overflow-wrap: break-word;
  box-shadow: var(--shadow-md);
  pointer-events: none;
  opacity: 0;
  translate: 0 var(--shift);
  transition:
    opacity 100ms var(--ease-out),
    translate 100ms var(--ease-out),
    display 100ms allow-discrete,
    overlay 100ms allow-discrete;
}

/* Shortcuts keep each action on one line, beside its keys. */
.tooltip:has(.key-tip) {
  max-width: 360px;
}

/* Buttons in it: they bring their own spacing. It takes the pointer, but not while it fades out. */
.interactive {
  padding: 4px;
  white-space: normal;
}

.interactive:popover-open {
  pointer-events: auto;
}

/* The caret: a triangle of borders, pointing back at the target. */
.tooltip::before {
  content: '';
  position: absolute;
  border: var(--caret-size) solid transparent;
}

.tooltip[data-side='top']::before {
  top: 100%;
  left: calc(var(--caret) - var(--caret-size));
  border-top-color: var(--ink);
  border-bottom-width: 0;
}

.tooltip[data-side='bottom']::before {
  bottom: 100%;
  left: calc(var(--caret) - var(--caret-size));
  border-bottom-color: var(--ink);
  border-top-width: 0;
}

.tooltip[data-side='left']::before {
  left: 100%;
  top: calc(var(--caret) - var(--caret-size));
  border-left-color: var(--ink);
  border-right-width: 0;
}

.tooltip[data-side='right']::before {
  right: 100%;
  top: calc(var(--caret) - var(--caret-size));
  border-right-color: var(--ink);
  border-left-width: 0;
}

/* It slides in from its target. */
.tooltip[data-side='bottom'] {
  translate: 0 calc(-1 * var(--shift));
}

.tooltip[data-side='left'] {
  translate: var(--shift) 0;
}

.tooltip[data-side='right'] {
  translate: calc(-1 * var(--shift)) 0;
}

.tooltip:popover-open {
  opacity: 1;
  translate: 0 0;
}

@starting-style {
  .tooltip:popover-open {
    opacity: 0;
  }
}
</style>
