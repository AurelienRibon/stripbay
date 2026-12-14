<script setup lang="ts">
import { computed } from 'vue';
import { growIn, shrinkOut } from '../app/motion';
import RollingCount from '../app/RollingCount.vue';
import { groupOfScene, type Scene } from '../app/scene';
import StateMessage from '../components/StateMessage.vue';
import { lettingGo } from './liquid';
import RackFlights from './RackFlights.vue';
import type { RackGroup } from './rackGlide';
import RackPile from './RackPile.vue';
import RackSlots from './RackSlots.vue';
import { olderShown, onOthersShown } from './state';
import type { Strip } from './strips';

// The rack of the Overview: one bay holding every ticket that moves as a strip, under three designators. What
// needs the owner, the calls waiting for long piled up behind the fresh ones, and under them the tickets he set
// aside as waiting on someone else. Then what the agents work on, then what was closed today. Each designator
// counts its strips. It draws `scene`, which glides from what the rack showed to what it shows (rackGlide.ts):
// nothing in it jumps. The layer under the strips draws the one in hand, joined to its sheet, and the one above
// them a strip that flies with its join (liquid.ts).
// `error`: why the rack could not be loaded. `loading`: nothing is known yet.
const props = defineProps<{
  scene: Scene<RackGroup>;
  stripOf: (id: string) => Strip | undefined;
  loading: boolean;
  error: string | null;
}>();
const emit = defineEmits<{ open: [] }>(); // the owner opened a strip, to write in its sheet

const groups = computed(() => ({
  fresh: groupOfScene(props.scene, 'fresh'),
  older: groupOfScene(props.scene, 'older'),
  onOthers: groupOfScene(props.scene, 'onOthers'),
  working: groupOfScene(props.scene, 'working'),
  done: groupOfScene(props.scene, 'done'),
}));
const calls = computed(() => (groups.value.fresh?.count ?? 0) + (groups.value.older?.count ?? 0));
const known = computed(() => !props.loading && !props.error);
// What a designator says of a group with no strip, once the last one has left.
const quiet = computed(() => ({
  calls: !groups.value.fresh && !groups.value.older && !lettingGo.value,
  working: !groups.value.working && !lettingGo.value,
  done: !groups.value.done && !lettingGo.value,
}));
</script>

<template>
  <div class="rack">
    <svg class="join" data-strip-join aria-hidden="true" />

    <h2 class="designator">
      Needs you
      <RollingCount :value="calls" zero :class="['count', { calling: calls }]" />
    </h2>
    <StateMessage v-if="error" title="Could not load" tone="error" class="block">{{ error }}</StateMessage>
    <div v-else-if="loading" class="skeleton block" style="height: 120px" />
    <template v-else>
      <Transition :css="false" @enter="growIn" @leave="shrinkOut">
        <div v-if="quiet.calls" class="quiet">
          <p>
            Nothing waits on you. Agent questions and requests, finished work to review and pull requests that could not
            be merged show up here.
          </p>
        </div>
      </Transition>
      <RackSlots data-group="fresh" :group="groups.fresh" :strip-of="stripOf" @open="emit('open')" />
      <RackPile
        name="older"
        :group="groups.older"
        :open="olderShown"
        :strip-of="stripOf"
        @toggle="olderShown = !olderShown"
        @open="emit('open')"
      >
        waiting for more than 3 days
      </RackPile>
      <RackPile
        name="onOthers"
        :group="groups.onOthers"
        :open="onOthersShown"
        :strip-of="stripOf"
        @toggle="onOthersShown = !onOthersShown"
        @open="emit('open')"
      >
        waiting on others
      </RackPile>
    </template>

    <h2 class="designator">
      In progress
      <RollingCount :value="groups.working?.count ?? 0" zero class="count" />
    </h2>
    <div v-if="loading" class="skeleton block" style="height: 80px" />
    <template v-else-if="known">
      <Transition :css="false" @enter="growIn" @leave="shrinkOut">
        <div v-if="quiet.working" class="quiet">
          <p>No agent is on a ticket right now. To start one, copy the agent prompt of a ticket into a session.</p>
        </div>
      </Transition>
      <RackSlots data-group="working" :group="groups.working" :strip-of="stripOf" @open="emit('open')" />
    </template>

    <h2 class="designator">
      Done today
      <RollingCount :value="groups.done?.count ?? 0" zero class="count" />
    </h2>
    <template v-if="known">
      <Transition :css="false" @enter="growIn" @leave="shrinkOut">
        <div v-if="quiet.done" class="quiet"><p>Nothing closed yet.</p></div>
      </Transition>
      <RackSlots data-group="done" :group="groups.done" :strip-of="stripOf" @open="emit('open')" />
    </template>

    <svg class="join air" data-strip-air aria-hidden="true" />
    <RackFlights :flights="scene.flights" :strip-of="stripOf" />
  </div>
</template>

<style scoped>
/* Above the sheet: the join of the strip in hand runs over its edge. Each of its parts brings the space under it:
   one that grows in or shrinks out takes it along. */
.rack {
  --strip-height: 38px;
  --strip-gap: 3px;
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  padding: 8px 8px calc(8px - var(--strip-gap));
  border: 1px solid var(--bay-line);
  border-radius: 11px;
  background: var(--bay);
}

.designator {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 30px;
  margin-bottom: var(--strip-gap);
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
  transition:
    background 300ms var(--ease-out),
    color 300ms var(--ease-out);
}

/* The one place of the page in the yellow of Stripbay: how many strips call for the owner. */
.count.calling {
  background: var(--brand);
  color: var(--on-brand);
}

.quiet p {
  max-width: 52ch;
  margin: 0;
  padding: 2px 4px calc(4px + var(--strip-gap));
  color: var(--bay-ink-2);
  font-size: var(--text-sm);
  text-wrap: pretty;
}

.resizing {
  overflow: hidden;
}

.block {
  margin-bottom: var(--strip-gap);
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

/* Above the strips: a strip that flies with its join passes over the others. */
.join.air {
  z-index: 2;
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
