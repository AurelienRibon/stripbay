<script setup lang="ts" generic="T extends string">
import { computed, useId } from 'vue';

// A choice among a few levels, lightest first, all in sight: a slider whose track heats up with the level, the name
// of each level under the place the thumb takes for it (a click there sets it), the level chosen above, in its color.
// With no level chosen (null) it stays grey, until a touch picks one. `aside` sits beside the level, `stop` replaces
// the name under the track.
const props = defineProps<{ label: string; levels: Level<T>[]; modelValue: T | null }>();
const emit = defineEmits<{ 'update:modelValue': [value: T] }>();
defineSlots<{ aside?(): unknown; stop?(props: { level: Level<T> }): unknown }>();

const inputId = useId();
const last = computed(() => props.levels.length - 1);
const unset = computed(() => props.modelValue === null);
const rank = computed({
  get: () =>
    Math.max(
      0,
      props.levels.findIndex((level) => level.value === props.modelValue),
    ),
  set: (at: number) => choose(props.levels[at]),
});
const current = computed(() => (unset.value ? undefined : props.levels[rank.value]));
const heat = computed(() => ({
  '--ratio': rank.value / last.value,
  '--heat': current.value?.color ?? 'var(--line-strong)',
  '--ramp': unset.value
    ? 'var(--surface-2)'
    : `linear-gradient(to right, ${props.levels.map((level) => level.color).join(', ')})`,
}));

function choose(level: Level<T> | undefined): void {
  if (level && level.value !== props.modelValue) emit('update:modelValue', level.value);
}

// A press on the grey thumb chooses the level it rests on: the range input says nothing when its value stays.
function onPress(): void {
  if (unset.value) choose(props.levels[rank.value]);
}
</script>

<template>
  <div :class="['level-slider', { unset }]" :style="heat">
    <div class="row">
      <label class="name" :for="inputId">{{ label }}</label>
      <span class="level">{{ current?.title ?? current?.name }}</span>
      <slot name="aside" />
    </div>
    <input
      :id="inputId"
      v-model.number="rank"
      type="range"
      class="slider"
      min="0"
      :max="last"
      step="1"
      :aria-valuetext="current?.title ?? current?.name ?? 'None'"
      @pointerdown="onPress"
    />
    <div class="stops">
      <button
        v-for="(level, at) in levels"
        :key="level.value"
        type="button"
        tabindex="-1"
        :class="['stop', { current: level.value === modelValue }]"
        :style="{ '--at': at / last }"
        :aria-label="level.name"
        @click="choose(level)"
      >
        <slot name="stop" :level="level">{{ level.name }}</slot>
      </button>
    </div>
  </div>
</template>

<script lang="ts">
export interface Level<T> {
  value: T;
  name: string; // under the track
  title?: string; // above it once chosen, the name when not given
  color: string;
}
</script>

<style scoped>
.level-slider {
  --thumb: 16px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.row {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-height: 26px;
}

.name {
  margin-right: auto;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

.level {
  color: var(--heat);
  font-size: var(--text-md);
  font-weight: 600;
  transition: color 200ms var(--ease-out);
}

/* The whole ramp lies under the track, covered from the thumb on. */
.slider {
  --fill: calc(var(--thumb) / 2 + (100% - var(--thumb)) * var(--ratio));
  --track: linear-gradient(to right, transparent var(--fill), var(--surface-2) var(--fill)), var(--ramp);
  appearance: none;
  width: 100%;
  height: var(--thumb);
  margin: 0;
  background: none;
  cursor: pointer;
}

.slider::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 3px;
  background: var(--track);
}

.slider::-moz-range-track {
  height: 6px;
  border-radius: 3px;
  background: var(--track);
}

.slider::-webkit-slider-thumb {
  appearance: none;
  width: var(--thumb);
  height: var(--thumb);
  margin-top: -5px;
  border: 2px solid var(--heat);
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  transition: border-color 200ms var(--ease-out);
}

.slider::-moz-range-thumb {
  box-sizing: border-box;
  width: var(--thumb);
  height: var(--thumb);
  border: 2px solid var(--heat);
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.slider:focus-visible {
  outline: none;
}

.slider:focus-visible::-webkit-slider-thumb {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.slider:focus-visible::-moz-range-thumb {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* Each name sits under the place the thumb takes for it; the first and the last stay inside the card. */
.stops {
  position: relative;
  height: 18px;
}

.stop {
  position: absolute;
  left: calc(var(--thumb) / 2 + (100% - var(--thumb)) * var(--at));
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--ink-3);
  font-size: 11px;
  line-height: 14px;
  white-space: nowrap;
  cursor: pointer;
  transform: translateX(-50%);
  transition: color 150ms var(--ease-out);
}

.stop:first-child {
  transform: translateX(calc(var(--thumb) / -2));
}

.stop:last-child {
  transform: translateX(calc(-100% + var(--thumb) / 2));
}

.unset .stop {
  opacity: 0.6;
}

.stop:hover {
  color: var(--ink);
}

.stop.current {
  color: var(--ink);
  font-weight: 600;
}
</style>
