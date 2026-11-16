<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { popoverSpot } from '../lib/popover-spot';

// A card that opens like a tooltip on the button of the trigger slot (popover-spot.ts), with a caret pointing at
// it. It is a popover, so it sits in the top layer and closes on Esc or an outside click by itself. Each opening
// mounts its content again: it reads what may have changed since, elsewhere. The last one stays while it fades out.
defineProps<{ label: string }>();
defineSlots<{
  trigger(props: { open: boolean; toggle: () => void }): unknown;
  default(props: { close: () => void }): unknown;
}>();

const anchor = ref<HTMLElement>();
const popover = ref<HTMLDivElement>();
const open = ref(false);
const openings = ref(0);

// The content may grow a moment after the card shows (presets that load): it grows away from the button, and
// moves if it no longer fits.
const resizes = new ResizeObserver(() => open.value && place());
onMounted(() => popover.value && resizes.observe(popover.value));
onBeforeUnmount(() => resizes.disconnect());

function toggle(): void {
  if (open.value) close();
  else void show();
}

async function show(): Promise<void> {
  openings.value += 1;
  await nextTick();
  popover.value?.showPopover();
  place();
}

function close(): void {
  popover.value?.hidePopover();
}

function onToggle(event: Event): void {
  open.value = event instanceof ToggleEvent && event.newState === 'open';
}

// Set on the element itself, before the first frame: the side also sets where the card grows from.
function place(): void {
  const card = popover.value;
  if (!card || !anchor.value) return;
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const spot = popoverSpot(
    anchor.value.getBoundingClientRect(),
    { width: card.offsetWidth, height: card.offsetHeight },
    viewport,
  );
  card.dataset.side = spot.side;
  card.style.top = spot.side === 'below' ? `${spot.offset}px` : 'auto';
  card.style.bottom = spot.side === 'above' ? `${spot.offset}px` : 'auto';
  card.style.left = `${spot.left}px`;
  card.style.setProperty('--caret', `${spot.caret}px`);
}
</script>

<template>
  <div ref="anchor" class="anchor">
    <slot name="trigger" :open="open" :toggle="toggle" />
    <div ref="popover" popover="auto" class="popover" role="dialog" :aria-label="label" @toggle="onToggle">
      <div v-if="openings" :key="openings" class="content"><slot :close="close" /></div>
    </div>
  </div>
</template>

<style scoped>
.anchor {
  display: flex;
  align-items: center;
}

.popover {
  --caret-size: 9px;
  inset: auto;
  margin: 0;
  padding: 0;
  overflow: visible;
  border: 0;
  background: none;
  opacity: 0;
  scale: 0.96;
  transform-origin: var(--caret) 100%;
  transition:
    opacity 140ms var(--ease-out),
    scale 140ms var(--ease-out),
    display 140ms allow-discrete,
    overlay 140ms allow-discrete;
}

.popover[data-side='below'] {
  transform-origin: var(--caret) 0;
}

.popover:popover-open {
  opacity: 1;
  scale: 1;
}

@starting-style {
  .popover:popover-open {
    opacity: 0;
    scale: 0.96;
  }
}

.content {
  width: 288px;
}

.content > :deep(*) {
  box-shadow: var(--shadow-lg);
}

/* A square on the edge of the card, turned a quarter: the half outside points at the button. */
.popover::after {
  content: '';
  position: absolute;
  left: var(--caret);
  width: var(--caret-size);
  height: var(--caret-size);
  border: 1px solid var(--line-strong);
  background: var(--surface);
  translate: -50% 0;
  rotate: 45deg;
}

.popover[data-side='above']::after {
  bottom: calc(var(--caret-size) / -2);
  border-top: 0;
  border-left: 0;
}

.popover[data-side='below']::after {
  top: calc(var(--caret-size) / -2);
  border-right: 0;
  border-bottom: 0;
}
</style>
