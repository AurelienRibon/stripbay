<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import { growIn, shrinkOut } from '../app/motion';
import RollingCount from '../app/RollingCount.vue';
import type { Beat, SceneGroup } from '../app/scene';
import type { RackGroup } from './rackGlide';
import RackSlots from './RackSlots.vue';
import type { Strip } from './strips';

// Strips of the rack piled up behind one line: how many, what they are in its words, and a click to lay them out
// under it. The pile comes with its first strip and goes with its last. A strip that goes behind it flies into it:
// its outline says so on the way, and it holds the color of the strip a moment once it took it in. `group` is
// undefined while nothing is piled up.
defineProps<{
  name: RackGroup;
  group: SceneGroup<RackGroup> | undefined;
  open: boolean;
  stripOf: (id: string) => Strip | undefined;
}>();
const emit = defineEmits<{ toggle: []; open: [] }>(); // open: the owner opened one of its strips
</script>

<script lang="ts">
// Two identical animations: switching from one to the other replays it on an element still animating.
function glowClass(glow: Beat | null): string[] {
  return glow ? [`glow-${glow.round % 2}`, `tone-${glow.tone}`] : [];
}
</script>

<template>
  <Transition :css="false" @enter="growIn" @leave="shrinkOut">
    <div v-if="group" class="piled" :data-group="name">
      <button
        type="button"
        :class="['pile', { open }, group.aim && ['aim', `tone-${group.aim}`], ...glowClass(group.glow)]"
        :aria-expanded="open"
        data-head
        @click="emit('toggle')"
      >
        <span class="head callsign num">+<RollingCount :value="group.count" /></span>
        <span class="text truncate"><slot /></span>
        <ChevronDown aria-hidden="true" class="chevron" />
      </button>
      <RackSlots :group="group" :strip-of="stripOf" @open="emit('open')" />
    </div>
  </Transition>
</template>

<style scoped>
/* The space around the pile is its own: it comes and goes with it. */
.piled {
  display: flow-root;
}

.resizing {
  overflow: hidden;
}

.pile {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr) auto;
  align-items: center;
  width: 100%;
  height: var(--strip-height);
  margin: 5px 0 calc(7px + var(--strip-gap));
  padding: 0;
  border: 1px solid var(--strip-line);
  border-radius: var(--radius-sm);
  background: var(--strip-rest);
  /* The edges of two more strips under it. */
  box-shadow:
    0 4px 0 -1px var(--strip-rest),
    0 4px 0 0 var(--strip-line),
    0 8px 0 -2px var(--strip-rest),
    0 8px 0 -1px var(--strip-line);
  color: var(--ink-2);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  transition:
    margin-bottom 380ms cubic-bezier(0.45, 0, 0.2, 1),
    box-shadow 380ms cubic-bezier(0.45, 0, 0.2, 1);
}

/* Laid out, nothing is left under it. */
.pile.open {
  margin-bottom: var(--strip-gap);
  box-shadow:
    0 0 0 0 var(--strip-rest),
    0 0 0 0 var(--strip-line),
    0 0 0 0 var(--strip-rest),
    0 0 0 0 var(--strip-line);
}

.pile:hover {
  background: var(--strip);
  color: var(--ink);
}

.pile:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

/* A strip is on its way behind it. */
.pile.aim {
  outline: 1.5px dashed color-mix(in srgb, var(--tone) 55%, transparent);
  outline-offset: 2px;
}

/* It just took one in. */
.pile::after {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: inherit;
  background: color-mix(in srgb, var(--tone) 14%, transparent);
  box-shadow: inset 3px 0 0 var(--tone);
  opacity: 0;
  pointer-events: none;
}

.glow-0::after {
  animation: glow-0 1.9s ease-out;
}

.glow-1::after {
  animation: glow-1 1.9s ease-out;
}

@keyframes glow-0 {
  0%,
  30% {
    opacity: 1;
  }
}

@keyframes glow-1 {
  0%,
  30% {
    opacity: 1;
  }
}

.head {
  display: flex;
  align-items: center;
  gap: 0.6ch;
  align-self: stretch;
  padding: 0 10px;
  border-right: 1px solid var(--strip-line);
  color: var(--ink-3);
  font-weight: 600;
}

.text {
  padding-left: 12px;
}

.chevron {
  width: 16px;
  height: 16px;
  margin: 0 10px;
  color: var(--ink-4);
  transition: rotate 200ms var(--ease-out);
}

.pile:hover .chevron {
  color: var(--ink-2);
}

.open .chevron {
  rotate: 180deg;
}
</style>
