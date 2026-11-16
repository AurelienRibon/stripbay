<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue';
import { tooltipSpot, type TooltipSide } from '../lib/tooltip-spot';

// A tooltip on whatever the slot holds, shown on hover or keyboard focus after a short delay, much quicker
// than the browser's `title`. It sits in the top layer (a manual popover), so dialogs and overflow never hide
// it. `text` may change while it shows ("Copied"): it moves to stay centred.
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

function show(): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    tip.value?.showPopover();
    place();
  }, DELAY_MS);
}

function hide(): void {
  clearTimeout(timer);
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
  position: fixed;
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
