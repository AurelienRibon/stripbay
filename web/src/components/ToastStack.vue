<script setup lang="ts">
import { ChevronRight, CircleAlert, Info } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { visibleAppOfTicketId } from '../composables/privacy';
import { dismissToast, holdToasts, releaseToasts, toasts, type Toast } from '../composables/toast';
import { appear, lineIn, lineOut, PIECES, resizeFrom, shapeOf, stopVanishing, vanish, type Size } from '../lib/island';
import AppDot from './AppDot.vue';

// The toasts share one dark island at the top center of the page, a line each, the newest on top. The island
// changes shape as they come and go, a toast about a ticket already there updates its line, and the pointer on
// the island holds them all.
const island = ref<HTMLElement>();
const COATS = ['far', 'near', 'ring', 'fill']; // what draws the island, bottom up: see .coat
const lines = computed(() => [...toasts.value].reverse().map((toast) => ({ toast, color: appColor(toast) })));

// What gives the island its size: the toasts it shows and what they say. Watched rather than the renders, which
// are the TransitionGroup's, and rather than the lines, rebuilt whenever the colors of the apps refresh.
const shape = computed(() => toasts.value.map((toast) => `${toast.id} ${toast.message}`).join('\n'));

// Its size before the shape changes, to glide to the one after. Null while it is hidden: the first line makes it
// appear.
let before: Size | null = null;

watch(
  shape,
  () => {
    before = island.value && staying(island.value) > 0 ? shapeOf(island.value) : null;
  },
  { flush: 'pre' },
);

watch(
  shape,
  () => {
    if (island.value && before && staying(island.value) > 0) resizeFrom(island.value, before);
  },
  { flush: 'post' },
);

function onEnter(line: Element, done: () => void): void {
  const box = island.value;
  if (!box) return done();
  stopVanishing(box);
  for (const leaving of box.querySelectorAll('[data-leaving]')) leaving.classList.add('gone');
  const first = staying(box) === 1;
  void (first ? appear(box, line) : lineIn(line)).then(done);
}

function onLeave(line: Element, done: () => void): void {
  const box = island.value;
  if (!box) return done();
  line.setAttribute('data-leaving', '');
  if (staying(box) === 0) {
    releaseToasts(); // gone from under the pointer, which may never leave it
    return void vanish(box, line).then(done);
  }
  void lineOut(line).then(() => {
    const from = shapeOf(box);
    line.classList.add('gone');
    resizeFrom(box, from);
    done();
  });
}

function appColor(toast: Toast): string | undefined {
  return toast.ticketId ? visibleAppOfTicketId(toast.ticketId)?.color : undefined;
}

function staying(box: HTMLElement): number {
  return box.querySelectorAll('.toast:not([data-leaving])').length;
}
</script>

<template>
  <div class="band">
    <div ref="island" class="island" aria-live="polite" @mouseenter="holdToasts" @mouseleave="releaseToasts">
      <div class="skin" aria-hidden="true">
        <div v-for="coat in COATS" :key="coat" :class="['coat', coat]">
          <span v-for="piece in PIECES" :key="piece" :class="piece" />
        </div>
      </div>
      <div class="view">
        <div class="lines">
          <TransitionGroup :css="false" @enter="onEnter" @leave="onLeave">
            <component
              :is="toast.to ? RouterLink : 'button'"
              v-for="{ toast, color } in lines"
              :key="toast.id"
              :to="toast.to"
              :type="toast.to ? undefined : 'button'"
              :class="['toast', toast.tone]"
              role="status"
              @click="dismissToast(toast.id)"
            >
              <span class="lead">
                <CircleAlert v-if="toast.tone === 'error'" />
                <AppDot v-else-if="color" :color="color" :size="10" />
                <Info v-else />
              </span>
              <span :key="toast.message" class="text">
                <strong v-if="toast.ticketId" class="ticket callsign">{{ toast.ticketId }}</strong>
                {{ toast.message }}
              </span>
              <ChevronRight v-if="toast.to" class="go" />
            </component>
          </TransitionGroup>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Top center of the page shown (beside the sidebar where anchors are not supported). The band lets clicks
   through, only the island takes them. */
.band {
  position: fixed;
  top: calc(var(--banner-height) + var(--s3));
  right: 0;
  left: var(--sidebar-width);
  right: anchor(--page right, 0px);
  left: anchor(--page left, var(--sidebar-width));
  z-index: 10;
  display: flex;
  justify-content: center;
  pointer-events: none;
}

.island {
  position: relative;
  max-width: min(560px, calc(100% - 40px));
  pointer-events: auto;
  transform-origin: 50% 18px; /* the dot it pops out of and back into, at its top (lib/island.ts) */
}

.island:not(:has(.toast)) {
  display: none;
}

/* The island's look, in coats rather than on its box, so that lib/island.ts changes its shape with transforms only:
   each coat is the union of a disc at each corner and two bars between them, reaching --outset past the island's
   edge. The shadows and the ring stand for box-shadows: --outset is their spread, translate their offset, and the
   blur half their blur radius. */
.skin {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.coat {
  --round: calc(20px + var(--outset));
  position: absolute;
  inset: calc(-1 * var(--outset));
}

.coat > * {
  position: absolute;
  transform-origin: 0 0;
  background: var(--paint);
}

.far {
  --outset: -8px;
  --paint: black;
  translate: 0 8px;
  filter: blur(12px);
  opacity: 0.45;
}

.near {
  --outset: -2px;
  --paint: black;
  translate: 0 2px;
  filter: blur(3px);
  opacity: 0.2;
}

.ring {
  --outset: 1px;
  --paint: var(--island-line);
}

.fill {
  --outset: 0px;
  --paint: var(--island);
}

.tl,
.tr,
.bl,
.br {
  width: calc(2 * var(--round));
  height: calc(2 * var(--round));
  border-radius: 50%;
}

.tl,
.tr {
  top: 0;
}

.bl,
.br {
  bottom: 0;
}

.tl,
.bl {
  left: 0;
}

.tr,
.br {
  right: 0;
}

.across {
  inset: var(--round) 0;
  min-height: 1px;
}

.down {
  inset: 0 var(--round);
  min-width: 1px;
}

/* What shows of the lines, the island's shape at rest: lib/island.ts scales it to each shape in between, and the
   lines back, so that they stay as they are. */
.view {
  position: relative;
  overflow: hidden;
  border-radius: 20px;
  transform-origin: 50% 0;
}

.lines {
  display: flex;
  flex-direction: column;
  padding: 2px 0;
  transform-origin: 50% 0;
}

.toast {
  display: flex;
  flex: none;
  align-items: center;
  gap: 9px;
  min-height: 36px;
  padding: 8px 14px 8px 12px;
  /* A toast that opens no page is a button: none of its default look. */
  border: 0;
  border-radius: 16px;
  background: transparent;
  color: var(--island-ink-2);
  font-size: var(--text-md);
  line-height: 20px;
  text-align: left;
  transition: background-color 120ms var(--ease-out);
}

.toast:hover,
.toast:focus-visible {
  outline: none;
  background: color-mix(in srgb, var(--island-ink) 8%, transparent);
}

.toast.gone {
  display: none;
}

.lead {
  display: grid;
  flex: none;
  place-items: center;
  width: 16px;
}

.lead svg {
  width: 15px;
  height: 15px;
  color: var(--island-ink-3);
}

.error .lead svg,
.error .text {
  color: var(--island-red);
}

/* Replays when the message changes: the updated line slides in. */
.text {
  min-width: 0;
  animation: swap-in 280ms var(--ease-out);
}

.ticket {
  margin-right: 2px;
  color: var(--island-ink);
  font-weight: 600;
}

.go {
  flex: none;
  width: 14px;
  height: 14px;
  margin-left: auto;
  color: var(--island-ink-3);
  opacity: 0;
  translate: -4px 0;
  transition:
    opacity 160ms var(--ease-out),
    translate 160ms var(--ease-out);
}

.toast:hover .go,
.toast:focus-visible .go {
  opacity: 1;
  translate: 0;
}

@keyframes swap-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}
</style>
