<script setup lang="ts">
import { nextTick, ref, shallowRef, watch } from 'vue';
import { hideFinderTip, holdFinderTip, releaseFinderTip, shownFinderTip } from '../composables/finderTip';
import { placedTooltip } from '../composables/tooltip';
import type { StoredFile } from '../lib/api';
import { tooltipSpot } from '../lib/tooltip-spot';
import RevealInFinder from '../ticket/RevealInFinder.vue';

// The bubble of every Finder tip, mounted once: under the artifact it is shown for, or on another side with room,
// never on the tooltip of the same artifact; its caret points at it. Light where the tooltip is dark: it is a
// button, not a label. It sits in the top layer (a manual popover), so dialogs and overflow never hide it, and goes
// away on scroll, which would leave it behind.
const tip = ref<HTMLDivElement>();
// The file it shows: kept while it fades out.
const file = shallowRef<StoredFile | null>(null);

watch(shownFinderTip, async (shown) => {
  if (!shown) return close();
  file.value = shown.file;
  open();
  await nextTick();
  place(shown.anchor);
});

// The tooltip may land a moment later, or on the side the tip took.
watch(placedTooltip, () => shownFinderTip.value && place(shownFinderTip.value.anchor));

function open(): void {
  if (tip.value?.matches(':popover-open')) return;
  tip.value?.showPopover();
  window.addEventListener('scroll', hideFinderTip, { capture: true, passive: true });
}

function close(): void {
  window.removeEventListener('scroll', hideFinderTip, { capture: true });
  if (tip.value?.matches(':popover-open')) tip.value.hidePopover();
}

function place(anchor: HTMLElement): void {
  const el = tip.value;
  if (!el || !el.matches(':popover-open')) return;
  const tooltip = placedTooltip.value;
  const spot = tooltipSpot(
    anchor.getBoundingClientRect(),
    { width: el.offsetWidth, height: el.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
    'bottom',
    tooltip?.anchor === anchor ? tooltip.side : undefined,
  );
  el.dataset.side = spot.side;
  el.style.top = `${spot.top}px`;
  el.style.left = `${spot.left}px`;
  el.style.setProperty('--caret', `${spot.caret}px`);
}
</script>

<template>
  <div ref="tip" popover="manual" class="finder-tip" @mouseenter="holdFinderTip" @mouseleave="releaseFinderTip">
    <RevealInFinder v-if="file" :file="file" labelled class="btn btn-sm" />
  </div>
</template>

<style scoped>
.finder-tip {
  --shift: 3px;
  --caret-size: 7px;
  position: fixed;
  overflow: visible;
  inset: auto;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  opacity: 0;
  translate: 0 calc(-1 * var(--shift));
  transition:
    opacity 100ms var(--ease-out),
    translate 100ms var(--ease-out),
    display 100ms allow-discrete,
    overlay 100ms allow-discrete;
}

.finder-tip .btn {
  box-shadow: var(--shadow-md);
}

/* The caret: a square on the edge of the button, turned a quarter, the half outside pointing at the artifact. It
   takes the colour of the button, hovered too. */
.finder-tip::after {
  content: '';
  position: absolute;
  width: var(--caret-size);
  height: var(--caret-size);
  border: 1px solid var(--line-strong);
  background: var(--surface);
  rotate: 45deg;
  pointer-events: none;
}

.finder-tip:hover::after {
  background: var(--surface-2);
}

.finder-tip:has(:disabled)::after {
  opacity: 0.5;
}

.finder-tip[data-side='bottom']::after {
  top: calc(var(--caret-size) / -2);
  left: calc(var(--caret) - var(--caret-size) / 2);
  border-right: 0;
  border-bottom: 0;
}

.finder-tip[data-side='top']::after {
  bottom: calc(var(--caret-size) / -2);
  left: calc(var(--caret) - var(--caret-size) / 2);
  border-top: 0;
  border-left: 0;
}

.finder-tip[data-side='right']::after {
  left: calc(var(--caret-size) / -2);
  top: calc(var(--caret) - var(--caret-size) / 2);
  border-top: 0;
  border-right: 0;
}

.finder-tip[data-side='left']::after {
  right: calc(var(--caret-size) / -2);
  top: calc(var(--caret) - var(--caret-size) / 2);
  border-bottom: 0;
  border-left: 0;
}

/* It slides in from its artifact. */
.finder-tip[data-side='top'] {
  translate: 0 var(--shift);
}

.finder-tip[data-side='right'] {
  translate: calc(-1 * var(--shift)) 0;
}

.finder-tip[data-side='left'] {
  translate: var(--shift) 0;
}

.finder-tip:popover-open {
  opacity: 1;
  translate: 0 0;
}

@starting-style {
  .finder-tip:popover-open {
    opacity: 0;
  }
}
</style>
