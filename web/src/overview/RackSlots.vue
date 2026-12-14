<script setup lang="ts">
import { computed } from 'vue';
import { growIn } from '../app/motion';
import type { SceneGroup } from '../app/scene';
import { stripOut } from './liquid';
import type { RackGroup } from './rackGlide';
import RackStrip from './RackStrip.vue';
import type { Strip } from './strips';

// The strips of one group of the rack, drawn as the rack moves (scene.ts): the place of a strip on its way opens,
// dashed in the color of where it goes, the one it left closes, and a strip that landed or just arrived wears a
// color for a moment. `group` is undefined while the rack has none of its strips.
const props = defineProps<{
  group: SceneGroup<RackGroup> | undefined;
  stripOf: (id: string) => Strip | undefined;
}>();
const emit = defineEmits<{ open: [] }>();

const slots = computed(() => (props.group?.slots ?? []).map((slot) => ({ slot, strip: props.stripOf(slot.id) })));
</script>

<template>
  <TransitionGroup tag="div" :css="false" @enter="growIn" @leave="stripOut">
    <div
      v-for="{ slot, strip } in slots"
      :key="slot.key"
      :data-slot="slot.key"
      :class="[
        'slot',
        slot.kind,
        slot.tint && `tone-${slot.tint.tone}`,
        { tinted: slot.kind === 'row' && slot.tint, fading: slot.fading, hidden: slot.hidden },
      ]"
      :style="{ '--hold': `${slot.hold}ms` }"
    >
      <div class="seat">
        <RackStrip v-if="slot.kind === 'row' && strip" :strip="strip" @open="emit('open')" />
      </div>
    </div>
  </TransitionGroup>
</template>

<style scoped>
/* The space under a strip is its slot's: a place opening or closing brings it or takes it away. */
.slot {
  position: relative;
  padding-bottom: var(--strip-gap);
}

.resizing {
  overflow: hidden;
}

/* A new strip waits for its place to open, then comes in. */
.seat {
  transition:
    opacity 320ms var(--ease-out),
    translate 320ms var(--ease-out);
}

.hidden > .seat {
  opacity: 0;
  translate: 0 -6px;
}

.pad > .seat,
.hole > .seat,
.trail > .seat {
  height: var(--strip-height);
  border-radius: var(--radius-sm);
}

/* Where a strip in flight lands, in the color of its group; then the place it left, until it closes. */
.pad > .seat,
.trail > .seat {
  animation: appear 200ms ease-out;
}

.pad > .seat {
  border: 1.5px dashed color-mix(in oklab, var(--tone) 60%, var(--strip));
  background: color-mix(in oklab, var(--tone) 13%, var(--strip));
}

.trail > .seat {
  border: 1.5px dashed color-mix(in srgb, var(--bay-ink) 24%, transparent);
}

/* A strip that moved wears the color of where it went, holds it so the eye finds it, then lets it fade. The color
   lies on the strip: in hand, it leans to the sheet with it. */
.tinted .strip::after {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: inherit;
  background: color-mix(in srgb, var(--tone) 12%, transparent);
  box-shadow: inset 3px 0 0 var(--tone);
  pointer-events: none;
}

.tinted.fading .strip::after {
  animation: tint-out 2400ms ease-in var(--hold) forwards;
}

@keyframes tint-out {
  to {
    opacity: 0;
  }
}

@keyframes appear {
  from {
    opacity: 0;
  }
}
</style>
