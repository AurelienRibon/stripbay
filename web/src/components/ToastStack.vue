<script setup lang="ts">
import { ChevronRight, CircleAlert, Info } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { visibleAppOfTicketId } from '../composables/privacy';
import { dismissToast, holdToasts, releaseToasts, toasts, type Toast } from '../composables/toast';
import { appear, lineIn, lineOut, resizeFrom, stopVanishing, vanish } from '../lib/island';
import AppDot from './AppDot.vue';

// The toasts share one dark island at the top center of the page, a line each, the newest on top. The island
// changes shape as they come and go, a toast about a ticket already there updates its line, and the pointer on
// the island holds them all.
const island = ref<HTMLElement>();
const lines = computed(() => [...toasts.value].reverse().map((toast) => ({ toast, color: appColor(toast) })));

// What gives the island its size: the toasts it shows and what they say. Watched rather than the renders, which
// are the TransitionGroup's, and rather than the lines, rebuilt whenever the colors of the apps refresh.
const shape = computed(() => toasts.value.map((toast) => `${toast.id} ${toast.message}`).join('\n'));

// Its size before the shape changes, to glide to the one after. Null while it is hidden: the first line makes it
// appear.
let before: DOMRect | null = null;

watch(
  shape,
  () => {
    before = island.value && staying(island.value) > 0 ? island.value.getBoundingClientRect() : null;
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
    const from = box.getBoundingClientRect();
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
            <strong v-if="toast.ticketId" class="ticket">{{ toast.ticketId }}</strong>
            {{ toast.message }}
          </span>
          <ChevronRight v-if="toast.to" class="go" />
        </component>
      </TransitionGroup>
    </div>
  </div>
</template>

<style scoped>
/* Top center of the page shown (beside the sidebar where anchors are not supported). The band lets clicks
   through, only the island takes them. */
.band {
  position: fixed;
  top: var(--s3);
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
  display: flex;
  flex-direction: column;
  max-width: min(560px, calc(100% - 40px));
  padding: 2px 0;
  border-radius: 20px;
  background: var(--island);
  box-shadow:
    0 0 0 1px var(--island-line),
    0 8px 24px -8px rgb(0 0 0 / 0.45),
    0 2px 6px -2px rgb(0 0 0 / 0.2);
  overflow: hidden;
  pointer-events: auto;
  translate: 0 calc(var(--give) / 2);
}

/* What the island's height lacks of its new size as it swings around it (lib/island.ts animates it): it moves down
   by half of it and its lines back up as much, so that both its edges swing evenly around the text. */
@property --give {
  syntax: '<length>';
  inherits: true;
  initial-value: 0px;
}

.island:not(:has(.toast)) {
  display: none;
}

.toast {
  display: flex;
  flex: none;
  align-items: center;
  gap: 9px;
  min-height: 36px;
  /* While the island changes size, the lines keep their final width, centered: it opens and closes over them
     (lib/island.ts sets the width). */
  margin-inline: calc((100% - var(--lines-width, 100%)) / 2);
  translate: 0 calc(var(--give) / -2);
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
