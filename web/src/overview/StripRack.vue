<script setup lang="ts">
import { computed } from 'vue';
import StateMessage from '../components/StateMessage.vue';
import RackPile from './RackPile.vue';
import RackStrip from './RackStrip.vue';
import { olderShown, onOthersShown } from './state';
import type { CallStrip, TicketStrip } from './strips';

// The rack of the Overview: one bay holding every ticket that moves as a strip, under three designators. What
// needs the owner, the calls waiting for long piled up behind the fresh ones, and under them the tickets he set
// aside as waiting on someone else. Then what the agents work on, then what was closed today. Each designator
// counts its strips. The layer under them draws the one in hand, joined to its sheet (liquid.ts).
// `callsError` and `workingError`: why a list could not be loaded. `loading`: nothing is known yet.
const props = defineProps<{
  fresh: CallStrip[];
  older: CallStrip[];
  onOthers: TicketStrip[];
  working: TicketStrip[];
  done: TicketStrip[];
  loading: boolean;
  callsError: string | null;
  workingError: string | null;
}>();
const emit = defineEmits<{ open: [] }>(); // the owner opened a strip, to write in its sheet

const calls = computed(() => props.fresh.length + props.older.length);
</script>

<template>
  <div class="rack">
    <svg class="join" data-strip-join aria-hidden="true" />

    <h2 class="designator">
      Needs you
      <span :class="['count num', { calling: calls }]">{{ calls }}</span>
    </h2>
    <StateMessage v-if="callsError" title="Could not load" tone="error">{{ callsError }}</StateMessage>
    <div v-else-if="loading" class="skeleton block" style="height: 120px" />
    <template v-else>
      <p v-if="!calls" class="quiet">
        Nothing waits on you. Agent questions and requests, finished work to review and pull requests that could not be
        merged show up here.
      </p>
      <RackStrip v-for="strip in fresh" :key="strip.key" :strip="strip" @open="emit('open')" />
      <template v-if="older.length">
        <RackPile :count="older.length" :open="olderShown" @toggle="olderShown = !olderShown">
          waiting for more than 3 days
        </RackPile>
        <template v-if="olderShown">
          <RackStrip v-for="strip in older" :key="strip.key" :strip="strip" @open="emit('open')" />
        </template>
      </template>
      <template v-if="onOthers.length">
        <RackPile :count="onOthers.length" :open="onOthersShown" @toggle="onOthersShown = !onOthersShown">
          waiting on others
        </RackPile>
        <template v-if="onOthersShown">
          <RackStrip v-for="strip in onOthers" :key="strip.key" :strip="strip" @open="emit('open')" />
        </template>
      </template>
    </template>

    <h2 class="designator">
      In progress
      <span class="count num">{{ working.length }}</span>
    </h2>
    <StateMessage v-if="workingError" title="Could not load" tone="error">{{ workingError }}</StateMessage>
    <div v-else-if="loading" class="skeleton block" style="height: 80px" />
    <p v-else-if="!working.length" class="quiet">
      No agent is on a ticket right now. To start one, copy the agent prompt of a ticket into a session.
    </p>
    <RackStrip v-for="strip in working" :key="strip.key" :strip="strip" @open="emit('open')" />

    <h2 class="designator">
      Done today
      <span class="count num">{{ done.length }}</span>
    </h2>
    <p v-if="!loading && !done.length" class="quiet">Nothing closed yet.</p>
    <RackStrip v-for="strip in done" :key="strip.key" :strip="strip" @open="emit('open')" />
  </div>
</template>

<style scoped>
/* Above the sheet: the join of the strip in hand runs over its edge. */
.rack {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px;
  border: 1px solid var(--bay-line);
  border-radius: 11px;
  background: var(--bay);
}

.designator {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 30px;
  padding: 0 4px 3px;
  color: var(--bay-ink);
  font-size: var(--text-lg);
  font-weight: 700;
  letter-spacing: -0.01em;
}

.designator:not(:first-of-type) {
  margin-top: 14px;
}

.count {
  min-width: 22px;
  padding: 0 6px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--bay-ink) 11%, transparent);
  font: 650 var(--text-sm) / 20px var(--font-mono);
  text-align: center;
}

/* The one place of the page in the yellow of Stripbay: how many strips call for the owner. */
.count.calling {
  background: var(--brand);
  color: var(--on-brand);
}

.quiet {
  max-width: 52ch;
  margin: 0;
  padding: 2px 4px 4px;
  color: var(--bay-ink-2);
  font-size: var(--text-sm);
  text-wrap: pretty;
}

.block {
  border-radius: var(--radius-sm);
}

/* Under the strips, at the top left of the rack: what it draws is placed like them. */
.join {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

/* The strip in hand goes from a strip of the rack to a part of the sheet, as --mix says. Where its join opens
   into the sheet, its fill covers the edge of the sheet. */
.join :deep(.blob) {
  --mix: 0;
}

.join :deep(.fill) {
  fill: color-mix(in oklab, var(--surface) calc(var(--mix) * 100%), var(--strip-rest));
}

.join :deep(.wall-fill) {
  fill: var(--surface);
}

.join :deep(.edge) {
  fill: none;
  stroke: color-mix(in oklab, var(--hand-line) calc(var(--mix) * 100%), var(--strip-line));
  stroke-width: calc(1px + var(--mix) * 1px);
}

.join :deep(.wall-edge) {
  fill: none;
  stroke: var(--hand-line);
  stroke-width: 2px;
}
</style>
