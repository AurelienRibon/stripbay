<script setup lang="ts">
import { SlidersHorizontal } from 'lucide-vue-next';
import { computed } from 'vue';
import { MAX_CHROMA, MAX_LIGHTNESS, MIN_LIGHTNESS, TINT_PRESETS, type Tint } from '../../../src/core/tint-rules';
import { customTint, pickCustom, pickPreset, shownPreset, tint } from '../composables/tint';
import { vTooltip } from '../composables/tooltip';
import { tintHex, tintIsDark } from '../lib/tint';
import SettingsSection from './SettingsSection.vue';

// The color of the sidebar: a preset, or one of the owner's own, set with three sliders that show while it is the one
// picked. Every move applies and saves at once.
interface Slider {
  key: keyof Tint;
  label: string;
  min: number;
  max: number;
  step: number;
  track: string; // the colors the slider goes through, the other two values kept
}

const own = computed(() => shownPreset.value === null);
const ownSwatch = computed(() => (customTint.value ? swatch(customTint.value) : undefined));

const sliders = computed((): Slider[] => {
  const shown = customTint.value ?? tint.value;
  const span = MAX_LIGHTNESS - MIN_LIGHTNESS;
  return [
    {
      key: 'hue',
      label: 'Hue',
      min: 0,
      max: 360,
      step: 1,
      // A grey tint still shows which hue the slider is on.
      track: ramp((at) => ({ ...shown, hue: at * 360, chroma: Math.max(shown.chroma, 0.04) })),
    },
    {
      key: 'lightness',
      label: 'Lightness',
      min: MIN_LIGHTNESS,
      max: MAX_LIGHTNESS,
      step: 0.005,
      track: ramp((at) => ({ ...shown, lightness: MIN_LIGHTNESS + at * span })),
    },
    {
      key: 'chroma',
      label: 'Saturation',
      min: 0,
      max: MAX_CHROMA,
      step: 0.005,
      track: ramp((at) => ({ ...shown, chroma: at * MAX_CHROMA })),
    },
  ];
});

function slide(slider: Slider, event: Event): void {
  const shown = customTint.value ?? tint.value;
  pickCustom({ ...shown, [slider.key]: Number((event.target as HTMLInputElement).value) });
}

function swatch(of: Tint): { '--swatch': string; '--on-swatch': string } {
  return { '--swatch': tintHex(of), '--on-swatch': tintIsDark(of) ? '#eceeee' : '#141718' };
}

function ramp(at: (ratio: number) => Tint): string {
  const stops = Array.from({ length: 13 }, (_, stop) => tintHex(at(stop / 12)));
  return `linear-gradient(to right, ${stops.join(', ')})`;
}
</script>

<template>
  <SettingsSection title="Color">
    <template #description>Of the sidebar. The dark theme takes its darkest shades.</template>

    <div class="swatches" role="group" aria-label="Color of the sidebar">
      <button
        v-for="preset in TINT_PRESETS"
        :key="preset.key"
        type="button"
        class="swatch"
        :style="swatch(preset.tint)"
        :aria-label="preset.name"
        :aria-pressed="shownPreset === preset.key"
        v-tooltip="preset.name"
        @click="pickPreset(preset.key)"
      />
      <button
        type="button"
        :class="['swatch', 'own', { unset: !ownSwatch }]"
        :style="ownSwatch"
        aria-label="Your own"
        :aria-pressed="own"
        v-tooltip="'Your own'"
        @click="pickCustom()"
      >
        <SlidersHorizontal />
      </button>
    </div>

    <div v-if="own" class="sliders">
      <label v-for="slider in sliders" :key="slider.key" class="slider">
        <span>{{ slider.label }}</span>
        <input
          type="range"
          :min="slider.min"
          :max="slider.max"
          :step="slider.step"
          :value="(customTint ?? tint)[slider.key]"
          :style="{ '--track': slider.track }"
          @input="slide(slider, $event)"
        />
      </label>
    </div>
  </SettingsSection>
</template>

<style scoped>
.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}

.swatch {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--ink) 16%, transparent);
  border-radius: var(--radius-md);
  background: var(--swatch);
  color: var(--on-swatch);
  cursor: pointer;
  transition: scale 150ms var(--ease-out);
}

.swatch:hover {
  scale: 1.06;
}

.swatch[aria-pressed='true'] {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}

.swatch:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.own.unset {
  border-style: dashed;
  border-color: var(--line-strong);
  background: none;
  color: var(--ink-3);
}

.own svg {
  width: 14px;
  height: 14px;
}

.sliders {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  max-width: 420px;
}

.slider {
  display: grid;
  grid-template-columns: 84px 1fr;
  align-items: center;
  gap: var(--s3);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 500;
}

.slider input {
  --thumb: 18px;
  appearance: none;
  width: 100%;
  height: var(--thumb);
  margin: 0;
  background: none;
  cursor: pointer;
}

.slider input::-webkit-slider-runnable-track {
  height: 10px;
  border-radius: 5px;
  background: var(--track);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 14%, transparent);
}

.slider input::-moz-range-track {
  height: 10px;
  border-radius: 5px;
  background: var(--track);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 14%, transparent);
}

.slider input::-webkit-slider-thumb {
  appearance: none;
  width: var(--thumb);
  height: var(--thumb);
  margin-top: -4px;
  border: 2px solid var(--ink);
  border-radius: 50%;
  background: #ffffff;
  box-shadow: var(--shadow-sm);
}

.slider input::-moz-range-thumb {
  box-sizing: border-box;
  width: var(--thumb);
  height: var(--thumb);
  border: 2px solid var(--ink);
  border-radius: 50%;
  background: #ffffff;
  box-shadow: var(--shadow-sm);
}

.slider input:focus-visible {
  outline: none;
}

.slider input:focus-visible::-webkit-slider-thumb {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.slider input:focus-visible::-moz-range-thumb {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
