<script setup lang="ts">
import { Footprints } from 'lucide-vue-next';
import { computed, useId } from 'vue';
import type { App, OwnerMove } from '../../../src/core/types';
import { holdPage } from '../composables/pageReady';
import { dayLabel, now, startOfDay } from '../lib/time';
import PinShelf from '../pins/PinShelf.vue';
import BlockHead from './BlockHead.vue';
import MoveRow from './MoveRow.vue';
import { appMoves } from './rail';

// The column on the right of an app's list: its pins, then what the owner last did on its tickets, a row per
// ticket, the last one first, day by day. Its size depends on the window only and it scrolls on its own: nothing in
// it ever moves the list, or the page.
const props = defineProps<{ app: App }>();

const moves = appMoves.use(() => props.app.key);
holdPage(() => !moves.loading.value);
const days = computed(() => byDay(moves.data.value ?? [], now.value));
const headId = useId();
</script>

<script lang="ts">
interface Day {
  label: string;
  today: boolean;
  moves: OwnerMove[];
}

function byDay(moves: OwnerMove[], at: number): Day[] {
  const midnight = startOfDay(at);
  const days: Day[] = [];
  for (const move of moves) {
    const label = dayLabel(move.at, at);
    const last = days.at(-1);
    if (last?.label === label) last.moves.push(move);
    else days.push({ label, today: move.at >= midnight, moves: [move] });
  }
  return days;
}
</script>

<template>
  <aside class="rail" :aria-label="`Beside the tickets of ${app.name}`">
    <PinShelf :app="app" railed />
    <section class="moves" :aria-labelledby="headId">
      <BlockHead :id="headId" :icon="Footprints">Your last moves</BlockHead>
      <div v-if="days.length" class="feed">
        <section v-for="day in days" :key="day.label" class="day">
          <h3 class="day-label">{{ day.label }}</h3>
          <TransitionGroup name="move" tag="div" class="rows">
            <MoveRow v-for="move in day.moves" :key="move.ticketId" :move="move" :today="day.today" />
          </TransitionGroup>
        </section>
      </div>
      <p v-else-if="moves.data.value" class="none">
        Nothing yet. The tickets of {{ app.name }} you answer, approve, set aside or delete show here, the last one
        first.
      </p>
    </section>
  </aside>
</template>

<style scoped>
/* Stuck where the page starts, as tall as the window leaves it. */
.rail {
  position: sticky;
  top: var(--page-top);
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--page-top) - var(--s12));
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
  scrollbar-width: thin;
  mask-image: linear-gradient(to bottom, #000 calc(100% - var(--s10)), transparent);
}

.day + .day {
  margin-top: var(--s4);
}

.day-label {
  margin: 0 0 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.rows {
  position: relative;
  margin: 0 -8px;
}

.none {
  color: var(--ink-3);
  font-size: var(--text-sm);
  text-wrap: pretty;
}

/* A move just made comes in at the top, and the rows below make room. One that leaves is replaced at once: the
   ticket has a newer move, or went to another day. */
.move-enter-active {
  transition:
    opacity 320ms var(--ease-out),
    transform 320ms var(--ease-out);
}

.move-enter-from {
  opacity: 0;
  transform: translateY(-6px);
}

.move-move {
  transition: transform 320ms var(--ease-out);
}

.move-leave-active {
  display: none;
}
</style>
