<script setup lang="ts">
import { CircleCheck } from 'lucide-vue-next';
import { computed, ref, useId, watch } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import RelTime from '../components/RelTime.vue';
import { vTooltip } from '../composables/tooltip';
import { now, shortDate } from '../lib/time';
import BlockHead from './BlockHead.vue';
import { closingDays, HISTORY_DAYS, latestClosed, weekCounts, type ClosingDay } from './closings';
import { settleIn, useHeightGlide } from './motion';
import RollingCount from './RollingCount.vue';

// What the app closed over the last four weeks, a bar a day: done in green, dropped in grey above, today marked
// under its bar. A bar lists the tickets of its day, the last ones closed show otherwise. Read from the tickets of
// the list: nothing to load.
const props = defineProps<{ tickets: TicketSummary[] }>();

const headId = useId();
const days = computed(() => closingDays(props.tickets, now.value));
const weeks = computed(() => weekCounts(days.value));
const tallest = computed(() => Math.max(1, ...days.value.map(closedOn)));
const chosen = ref<number | null>(null); // the start of the day whose tickets are listed
const chosenDay = computed(() => days.value.find((day) => day.start === chosen.value));
const since = computed(() => {
  const first = days.value[0];
  return first ? shortDate(new Date(first.start).toISOString()) : '';
});
const listed = computed(() =>
  chosenDay.value
    ? [...chosenDay.value.done, ...chosenDay.value.dropped].sort((a, b) => b.closedAt.localeCompare(a.closedAt))
    : latestClosed(props.tickets, LATEST),
);

// Another day listed settles in, and the block glides to its new height: Activity below follows.
const root = ref<HTMLElement>();
const list = ref<HTMLElement>();
useHeightGlide(
  () => root.value,
  () => listed.value.map((ticket) => ticket.id).join(),
);
watch(
  () => chosenDay.value?.start,
  () => list.value && settleIn(list.value),
  { flush: 'post' },
);

function choose(day: ClosingDay): void {
  chosen.value = chosen.value === day.start ? null : day.start;
}
</script>

<script lang="ts">
const LATEST = 5;

function closedOn(day: ClosingDay): number {
  return day.done.length + day.dropped.length;
}

function dayTip(day: ClosingDay): string {
  const date = new Date(day.start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const counts = [
    day.done.length && `${day.done.length} done`,
    day.dropped.length && `${day.dropped.length} dropped`,
  ].filter(Boolean);
  return `${date} · ${counts.join(', ') || 'nothing closed'}`;
}
</script>

<template>
  <section ref="root" class="closed" :aria-labelledby="headId">
    <BlockHead :id="headId" :icon="CircleCheck" :note="`${HISTORY_DAYS} days`">Closed</BlockHead>
    <p class="weeks">
      <RollingCount :value="weeks.current" zero class="count" /> closed this week,
      <RollingCount :value="weeks.previous" zero class="count" /> last week
    </p>

    <div :class="['bars', { choosing: chosenDay }]" role="group" aria-label="Tickets closed each day">
      <button
        v-for="(day, index) in days"
        :key="day.start"
        type="button"
        :class="[
          'bar',
          {
            today: index === days.length - 1,
            chosen: day === chosenDay,
            both: day.done.length > 0 && day.dropped.length > 0,
          },
        ]"
        :style="{ '--done': day.done.length / tallest, '--dropped': day.dropped.length / tallest }"
        :disabled="!closedOn(day)"
        :aria-pressed="day === chosenDay"
        :aria-label="dayTip(day)"
        v-tooltip="closedOn(day) ? dayTip(day) : null"
        @click="choose(day)"
      >
        <span class="fill">
          <span class="part dropped-part" />
          <span class="part done-part" />
        </span>
      </button>
    </div>
    <div class="axis">
      <span>{{ since }}</span>
      <span>Today</span>
    </div>

    <ul ref="list" class="list">
      <li v-for="ticket in listed" :key="ticket.id">
        <RouterLink :to="`/t/${ticket.id}`" :class="['row', { dropped: ticket.status === 'dropped' }]">
          <span class="id num">{{ ticket.id }}</span>
          <span class="title truncate">{{ ticket.title }}</span>
          <RelTime :at="ticket.closedAt" class="when" />
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.closed {
  padding-bottom: var(--s8);
}

.resizing {
  overflow: hidden;
}

.weeks {
  margin: 0 0 var(--s3);
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.count {
  color: var(--ink);
  font-weight: 600;
}

/* A bar is as tall as its day's share of the busiest one. Its parts slide up from under the baseline rather than
   stretch: transform only, and their rounded tops stay round. */
.bars {
  display: flex;
  gap: 3px;
  height: 56px;
}

.bar {
  position: relative;
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: 2px;
  background: none;
  cursor: pointer;
  transition: opacity 200ms var(--ease-out);
}

.bar:disabled {
  cursor: default;
}

.fill {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 0 0 2px 2px;
}

.part {
  position: absolute;
  inset: 0;
  border-radius: 2px 2px 0 0;
  transition:
    transform 380ms cubic-bezier(0.45, 0, 0.2, 1),
    background-color 150ms var(--ease-out);
}

.done-part {
  background: var(--green);
  transform: translateY(calc((1 - var(--done)) * 100%));
}

.dropped-part {
  background: var(--ink-4);
  transform: translateY(calc((1 - var(--done) - var(--dropped)) * 100%));
}

/* Done and dropped the same day: a hairline of the page parts them. */
.both .dropped-part {
  transform: translateY(calc((1 - var(--done) - var(--dropped)) * 100% - 2px));
}

.both .done-part {
  box-shadow: 0 -2px 0 var(--canvas);
}

.bar:disabled .fill {
  box-shadow: inset 0 -2px 0 var(--line-strong);
}

.bar:not(:disabled):hover .done-part,
.chosen .done-part {
  background: color-mix(in srgb, var(--green) 78%, var(--ink));
}

.bar:not(:disabled):hover .dropped-part,
.chosen .dropped-part {
  background: var(--ink-3);
}

.choosing .bar:not(.chosen) {
  opacity: 0.45;
}

.today::after {
  content: '';
  position: absolute;
  bottom: -8px;
  left: 50%;
  width: 4px;
  height: 4px;
  translate: -50% 0;
  border-radius: 50%;
  background: var(--ink-2);
}

.axis {
  display: flex;
  justify-content: space-between;
  margin-top: 12px;
  color: var(--ink-4);
  font-size: var(--text-xs);
}

.list {
  margin: var(--s2) 0 0;
  padding: 0;
  list-style: none;
}

.row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 -8px;
  padding: 5px 8px;
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
  transition: background-color 120ms var(--ease-out);
}

.row:hover {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.id {
  flex: none;
  color: var(--ink-3);
  font-weight: 500;
}

.title {
  flex: 1;
  min-width: 0;
  color: var(--ink);
}

.dropped .title {
  color: var(--ink-3);
  text-decoration: line-through;
  text-decoration-color: var(--ink-4);
}

.when {
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-xs);
}
</style>
