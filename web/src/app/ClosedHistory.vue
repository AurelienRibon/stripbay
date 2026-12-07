<script setup lang="ts">
import { CircleCheck } from 'lucide-vue-next';
import { computed, reactive, ref, useId, watch } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import RelTime from '../components/RelTime.vue';
import { vTooltip } from '../composables/tooltip';
import { now } from '../lib/time';
import BlockHead from './BlockHead.vue';
import {
  closedOn,
  closingBars,
  fittingScale,
  latestClosed,
  SCALE_ORDER,
  SCALES,
  type ClosingBar,
  type Scale,
} from './closings';
import { riseIn, settleIn, useHeightGlide } from './motion';

// What the app closed, a bar a day, a week or a month: done in green, dropped in grey above, the current one marked
// under its bar. It opens on the scale the app's pace fills, the owner's pick holds for the app. A bar lists its
// tickets, the last ones closed show otherwise. Read from the tickets of the list: nothing to load.
const props = defineProps<{ appKey: string; tickets: TicketSummary[] }>();

const headId = useId();
const fitting = fittingScale(props.tickets, now.value); // once: the chart does not change scale under the eyes
const scale = computed(() => picked.get(props.appKey) ?? fitting);
const bars = computed(() => closingBars(props.tickets, now.value, scale.value));
const tallest = computed(() => Math.max(1, ...bars.value.map(closedOn)));
const chosen = ref<number | null>(null); // the start of the bar whose tickets are listed
const chosenBar = computed(() => bars.value.find((bar) => bar.start === chosen.value));
const ofBar = computed(() =>
  chosenBar.value
    ? [...chosenBar.value.done, ...chosenBar.value.dropped].sort((a, b) => b.closedAt.localeCompare(a.closedAt))
    : [],
);
const listed = computed(() =>
  chosenBar.value ? ofBar.value.slice(0, BAR_LISTED) : latestClosed(props.tickets, LATEST),
);
const more = computed(() => ofBar.value.length - listed.value.length);
const since = computed(() => {
  const first = bars.value[0];
  return first ? startLabel(first, scale.value) : '';
});

// Another bar listed settles in, and the block glides to its new height: Activity below follows. Another scale
// raises its bars from the baseline.
const root = ref<HTMLElement>();
const list = ref<HTMLElement>();
const chart = ref<HTMLElement>();
useHeightGlide(
  () => root.value,
  () => `${listed.value.map((ticket) => ticket.id)} ${more.value}`,
);
watch(
  () => chosenBar.value?.start,
  () => list.value && settleIn(list.value),
  { flush: 'post' },
);
watch(scale, () => chart.value && riseIn([...chart.value.querySelectorAll('.part')]), { flush: 'post' });

function choose(bar: ClosingBar): void {
  chosen.value = chosen.value === bar.start ? null : bar.start;
}

function pick(next: Scale): void {
  chosen.value = null;
  picked.set(props.appKey, next);
}
</script>

<script lang="ts">
const LATEST = 3;
const BAR_LISTED = 5;
const CURRENT: Record<Scale, string> = { day: 'Today', week: 'This week', month: 'This month' };

// The scale the owner picked for each app, for as long as Docket is open.
const picked = reactive(new Map<string, Scale>());

// "Sat 5 Dec · 2 done, 1 dropped", "Week of 1 Dec · 9 done", "November · 40 done"
function barTip(bar: ClosingBar, scale: Scale): string {
  const counts: string[] = [];
  if (bar.done.length) counts.push(`${bar.done.length} done`);
  if (bar.dropped.length) counts.push(`${bar.dropped.length} dropped`);
  return `${barName(bar, scale)} · ${counts.join(', ') || 'nothing closed'}`;
}

function barName(bar: ClosingBar, scale: Scale): string {
  const date = new Date(bar.start);
  if (scale === 'day') return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  if (scale === 'week') return `Week of ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  return date.toLocaleDateString('en-GB', { month: 'long', year: thisYear(date) ? undefined : 'numeric' });
}

function startLabel(bar: ClosingBar, scale: Scale): string {
  const date = new Date(bar.start);
  if (scale !== 'month') return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return date.toLocaleDateString('en-GB', { month: 'short', year: thisYear(date) ? undefined : 'numeric' });
}

function thisYear(date: Date): boolean {
  return date.getFullYear() === new Date().getFullYear();
}
</script>

<template>
  <section ref="root" class="closed" :aria-labelledby="headId">
    <div class="top">
      <BlockHead :id="headId" :icon="CircleCheck">Closed</BlockHead>
      <div class="scales" role="group" aria-label="A bar per">
        <button v-for="key in SCALE_ORDER" :key="key" type="button" :aria-pressed="scale === key" @click="pick(key)">
          {{ SCALES[key].label }}
        </button>
      </div>
    </div>

    <div
      ref="chart"
      :class="['bars', { choosing: chosenBar }]"
      role="group"
      :aria-label="`Tickets closed each ${scale}`"
    >
      <button
        v-for="(bar, index) in bars"
        :key="`${scale} ${bar.start}`"
        type="button"
        :class="[
          'bar',
          {
            current: index === bars.length - 1,
            before: bar.before,
            chosen: bar === chosenBar,
            both: bar.done.length > 0 && bar.dropped.length > 0,
          },
        ]"
        :style="{ '--done': bar.done.length / tallest, '--dropped': bar.dropped.length / tallest }"
        :disabled="!closedOn(bar)"
        :aria-pressed="bar === chosenBar"
        :aria-label="barTip(bar, scale)"
        v-tooltip="closedOn(bar) ? barTip(bar, scale) : null"
        @click="choose(bar)"
      >
        <span class="fill">
          <span class="part dropped-part" />
          <span class="part done-part" />
        </span>
      </button>
    </div>
    <div class="axis">
      <span>{{ since }}</span>
      <span>{{ CURRENT[scale] }}</span>
    </div>

    <ul ref="list" class="list">
      <li v-for="ticket in listed" :key="ticket.id">
        <RouterLink :to="`/t/${ticket.id}`" :class="['row', { dropped: ticket.status === 'dropped' }]">
          <span class="id num">{{ ticket.id }}</span>
          <span class="title truncate">{{ ticket.title }}</span>
          <RelTime :at="ticket.closedAt" class="when" />
        </RouterLink>
      </li>
      <li v-if="more > 0" class="more num">and {{ more }} more</li>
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

/* The scales, quiet beside the title: the one shown reads like a selected tab. */
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.scales {
  display: flex;
  gap: 2px;
  margin-bottom: 4px;
}

.scales button {
  height: 22px;
  padding: 0 7px;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 120ms var(--ease-out),
    color 120ms var(--ease-out);
}

.scales button:hover {
  color: var(--ink-2);
}

.scales button[aria-pressed='true'] {
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  color: var(--ink);
}

/* A bar is as tall as its share of the busiest one. Its parts slide up from under the baseline rather than
   stretch: transform only, and their rounded tops stay round. */
.bars {
  display: flex;
  gap: 3px;
  height: 44px;
  margin-top: var(--s1);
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

/* Before the app's first ticket: nothing, not even the baseline. */
.bar.before .fill {
  box-shadow: none;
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

.current::after {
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
  margin-top: 10px;
  color: var(--ink-4);
  font-size: var(--text-xs);
}

.list {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}

.more {
  padding: 3px 0 0;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 -8px;
  padding: 4px 8px;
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
