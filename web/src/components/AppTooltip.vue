<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { tooltipSpot, type TooltipSide } from '../lib/tooltip-spot';

// A tooltip on whatever the slot holds, shown on hover or keyboard focus after a short delay, much quicker
// than the browser's `title`: a bubble whose caret points at the target. It sits in the top layer (a manual
// popover), so dialogs and overflow never hide it, and goes away on scroll, which would leave it behind.
// `text` may change while it shows ("Copied"): it moves to stay centred.
const props = withDefaults(defineProps<{ text: string; side?: TooltipSide }>(), { side: 'top' });

const DELAY_MS = 120;

const id = useId();
const target = ref<HTMLSpanElement>();
const tip = ref<HTMLDivElement>();
let timer: ReturnType<typeof setTimeout> | undefined;

watch(
  () => props.text,
  () => void nextTick(place),
);
onBeforeUnmount(hide);

function show(): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    tip.value?.showPopover();
    place();
    window.addEventListener('scroll', hide, { capture: true, passive: true });
  }, DELAY_MS);
}

function hide(): void {
  clearTimeout(timer);
  window.removeEventListener('scroll', hide, { capture: true });
  if (tip.value?.matches(':popover-open')) tip.value.hidePopover();
}

function place(): void {
  const el = tip.value;
  if (!el || !target.value || !el.matches(':popover-open')) return;
  const spot = tooltipSpot(
    target.value.getBoundingClientRect(),
    { width: el.offsetWidth, height: el.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
    props.side,
  );
  el.dataset.side = spot.side;
  el.style.top = `${spot.top}px`;
  el.style.left = `${spot.left}px`;
  el.style.setProperty('--caret', `${spot.caret}px`);
}
</script>

<template>
  <span
    ref="target"
    class="tooltip-target"
    :aria-describedby="id"
    @mouseenter="show"
    @mouseleave="hide"
    @focusin="show"
    @focusout="hide"
  >
    <slot />
  </span>
  <div :id="id" ref="tip" popover="manual" role="tooltip" class="tooltip">{{ text }}</div>
</template>

<style scoped>
.tooltip-target {
  display: inline-flex;
}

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
