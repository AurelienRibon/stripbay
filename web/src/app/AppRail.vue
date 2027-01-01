<script setup lang="ts">
import { Footprints } from 'lucide-vue-next';
import { computed, useId } from 'vue';
import type { App, OwnerMove } from '../../../src/core/types';
import { holdPage } from '../composables/pageReady';
import { dayLabel, now, startOfDay } from '../lib/time';
import PinShelf from '../pins/PinShelf.vue';
import BlockHead from './BlockHead.vue';
import { growIn, LANDING_MS, landIn, shrinkOut } from './motion';
import MoveRow from './MoveRow.vue';
import { appMoves } from './rail';

// The column on the right of an app's list: its pins, then what the owner last did on its tickets, a row per
// gesture, the last one first, day by day. Its size depends on the window only and it scrolls on its own: nothing in
// it ever moves the list, or the page. A move he just made lands on top as a ticket lands in the list: its place
// opens, dashed, and the rows below glide down to make room; the heads and rows that go shrink out.
const props = defineProps<{ app: App }>();

const moves = appMoves.use(() => props.app.key);
holdPage(() => !moves.loading.value);
const feed = computed(() => feedOf(moves.data.value ?? [], now.value));
const headId = useId();

function enter(el: Element, done: () => void): void {
  if (el.classList.contains('slot')) landIn(el, done);
  else growIn(el, done, LANDING_MS.open);
}
</script>

<script lang="ts">
// What the feed draws, the last move first: the head of each day, then its moves. A day keeps its key past midnight,
// when Today becomes Yesterday.
type Entry =
  { kind: 'day'; key: string; label: string } | { kind: 'move'; key: string; move: OwnerMove; today: boolean };

function feedOf(moves: OwnerMove[], at: number): Entry[] {
  const midnight = startOfDay(at);
  const entries: Entry[] = [];
  let day = '';
  for (const move of moves) {
    const start = startOfDay(Date.parse(move.at));
    if (start !== day) entries.push({ kind: 'day', key: `day ${start}`, label: dayLabel(move.at, at) });
    day = start;
    entries.push({ kind: 'move', key: `move ${move.eventId ?? move.ticketId}`, move, today: move.at >= midnight });
  }
  return entries;
}
</script>

<template>
  <aside class="rail" :aria-label="`Beside the tickets of ${app.name}`">
    <PinShelf :app="app" railed />
    <section class="moves" :aria-labelledby="headId">
      <BlockHead :id="headId" :icon="Footprints">Your last moves</BlockHead>
      <Transition :css="false" @leave="shrinkOut">
        <p v-if="moves.data.value && !feed.length" class="none">
          Nothing yet. The tickets of {{ app.name }} you create, answer, approve, set aside or delete show here, the
          last one first.
        </p>
      </Transition>
      <TransitionGroup v-if="moves.data.value" tag="div" class="feed" :css="false" @enter="enter" @leave="shrinkOut">
        <div v-for="entry in feed" :key="entry.key" :class="entry.kind === 'day' ? 'day' : 'slot'">
          <h3 v-if="entry.kind === 'day'" class="day-label">{{ entry.label }}</h3>
          <MoveRow v-else :move="entry.move" :today="entry.today" />
        </div>
      </TransitionGroup>
    </section>
  </aside>
</template>

<style scoped>
/* Stuck where the page starts, as tall as the window leaves it. */
.rail {
  position: sticky;
  top: calc(var(--banner-height) + var(--page-top));
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--banner-height) - var(--page-top) - var(--s12));
  min-width: 0;
}

/* Its heads are as tall as the header line: the first one sits on it, with the name of the app. */
.rail :deep(.block-head) {
  height: var(--head-height);
}

/* What the pins leave of the height. */
.moves {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

/* Its side margins leave room for the rows to light up past their text. */
.feed {
  flex: 1;
  min-height: 0;
  margin: 0 -8px;
  padding: 0 8px var(--s10);
  overflow-y: auto;
  overscroll-behavior: contain;
  mask-image: linear-gradient(to bottom, #000 calc(100% - var(--s10)), transparent);
}

/* The space around a head is its own, in margins it holds: a day growing in or shrinking out brings it or takes it
   away, from nothing. A head that a new day pushes down from the top opens its space above as that day grows in. */
.day {
  display: flow-root;
}

.day-label {
  margin: 0 0 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
  transition: margin-top 600ms cubic-bezier(0.45, 0, 0.2, 1);
}

.slot + .day .day-label {
  margin-top: var(--s4);
}

.slot {
  position: relative;
  isolation: isolate;
  margin: 0 -8px;
  border-radius: var(--radius-sm);
}

.resizing {
  overflow: hidden;
}

.none {
  color: var(--ink-3);
  font-size: var(--text-sm);
  text-wrap: pretty;
}

/* A move just made: its place opens, dashed (600 ms), the row drops into it once open (from 700 ms, as slowly),
   holds the color a moment, then lets it fade. The dashed place and the color lie behind the row. */
.landing::before,
.landing::after {
  content: '';
  position: absolute;
  z-index: -1;
  border-radius: var(--radius-sm);
  pointer-events: none;
}

.landing::before {
  inset: 3px 0;
  border: 1.5px dashed color-mix(in srgb, var(--accent) 55%, transparent);
  background: color-mix(in srgb, var(--accent-soft) 65%, transparent);
  animation: place 1300ms ease-out both;
}

.landing::after {
  inset: 0;
  background: var(--accent-soft);
  box-shadow: inset 3px 0 0 var(--accent);
  animation:
    show 600ms cubic-bezier(0.45, 0, 0.2, 1) 700ms both,
    tint-out 2400ms ease-in 2300ms forwards;
}

.landing > * {
  animation: drop 600ms cubic-bezier(0.45, 0, 0.2, 1) 700ms both;
}

/* In while the place opens, out as the row drops in. */
@keyframes place {
  0% {
    opacity: 0;
  }
  20%,
  54% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
}

@keyframes show {
  from {
    opacity: 0;
  }
}

@keyframes tint-out {
  to {
    opacity: 0;
  }
}

@keyframes drop {
  from {
    opacity: 0;
    translate: 0 -8px;
  }
}
</style>
