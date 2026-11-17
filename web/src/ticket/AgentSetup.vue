<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import {
  AGENT_EFFORTS,
  AGENT_MODEL_NAMES,
  AGENT_MODELS,
  type AgentEffort,
  type AgentLaunch,
} from '../../../src/core/types';
import OptionMenu from '../components/OptionMenu.vue';
import { attempt } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import { EFFORT_LABELS, setupLabel } from '../lib/agent-setup';
import { fetchAgentPresets } from '../lib/api';

// The card that sets the model and the effort of an agent, with the setups launched most one click away. What
// it is for goes below them, in the slot: the launch button of a ticket, the choice made for a new one.
const choice = defineModel<AgentLaunch>({ required: true });
defineProps<{ inputId: string }>(); // of the effort slider, unique on the page

const presets = ref<AgentLaunch[]>([]);

onMounted(async () => (presets.value = (await attempt(fetchAgentPresets)) ?? []));

// The slider moves over the efforts by their rank.
const level = computed({
  get: () => AGENT_EFFORTS.indexOf(choice.value.effort),
  set: (rank: number) => (choice.value = { ...choice.value, effort: AGENT_EFFORTS[rank] ?? choice.value.effort }),
});
const heat = computed(() => ({ '--ratio': level.value / LAST, '--heat': EFFORT_COLORS[choice.value.effort] }));

function isChosen(preset: AgentLaunch): boolean {
  return preset.model === choice.value.model && preset.effort === choice.value.effort;
}
</script>

<template>
  <section class="setup" :style="heat">
    <div class="row">
      <span class="name">Model</span>
      <OptionMenu
        :options="MODELS"
        :model-value="choice.model"
        label="Change model"
        @select="choice = { ...choice, model: $event }"
      >
        <template #trigger>
          <span class="chip">{{ AGENT_MODEL_NAMES[choice.model] }}<ChevronDown /></span>
        </template>
      </OptionMenu>
    </div>

    <div class="effort">
      <div class="row">
        <label class="name" :for="inputId">Effort</label>
        <span class="level">{{ EFFORT_LABELS[choice.effort] }}</span>
      </div>
      <input
        :id="inputId"
        v-model.number="level"
        type="range"
        class="slider"
        min="0"
        :max="LAST"
        step="1"
        :aria-valuetext="EFFORT_LABELS[choice.effort]"
      />
      <div class="stops">
        <button
          v-for="(effort, rank) in AGENT_EFFORTS"
          :key="effort"
          type="button"
          tabindex="-1"
          :class="['stop', { current: effort === choice.effort }]"
          :style="{ '--at': rank / LAST }"
          @click="choice = { ...choice, effort }"
        >
          {{ EFFORT_LABELS[effort] }}
        </button>
      </div>
    </div>

    <div v-if="presets.length" class="presets">
      <button
        v-for="preset in presets"
        :key="`${preset.model} ${preset.effort}`"
        type="button"
        :class="['preset', { current: isChosen(preset) }]"
        :aria-pressed="isChosen(preset)"
        v-tooltip="`${AGENT_MODEL_NAMES[preset.model]}, ${EFFORT_LABELS[preset.effort]} effort`"
        @click="choice = { ...preset }"
      >
        {{ setupLabel(preset) }}
      </button>
    </div>

    <slot />
  </section>
</template>

<script lang="ts">
const LAST = AGENT_EFFORTS.length - 1;

const MODELS = AGENT_MODELS.map((value) => ({ value, label: AGENT_MODEL_NAMES[value] }));

// The slider heats up with the effort: the track shows these in a row, up to the level chosen.
const EFFORT_COLORS: Record<AgentEffort, string> = {
  low: 'var(--green)',
  medium: 'var(--teal)',
  high: 'var(--amber)',
  xhigh: 'var(--red)',
  max: 'var(--violet)',
};
</script>

<style scoped>
.setup {
  --thumb: 16px;
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s3);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-md);
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2);
  min-height: 26px;
}

.name {
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

.chip {
  color: var(--ink);
  cursor: pointer;
}

.chip svg {
  width: 12px;
  height: 12px;
  color: var(--ink-3);
}

.effort {
  display: flex;
  flex-direction: column;
  gap: 2px;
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
  --track:
    linear-gradient(to right, transparent var(--fill), var(--surface-2) var(--fill)),
    linear-gradient(to right, var(--green), var(--teal), var(--amber), var(--red), var(--violet));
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

.stop:hover {
  color: var(--ink);
}

.stop.current {
  color: var(--ink);
  font-weight: 600;
}

/* Quiet and all alike: none says it is better than another. They fill the row, each as wide as its name. */
.presets {
  display: flex;
  gap: 6px;
}

.preset {
  flex: 1 1 auto;
  min-width: 0;
  height: 24px;
  padding: 0 6px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: none;
  color: var(--ink-3);
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: pointer;
  transition:
    color 150ms var(--ease-out),
    border-color 150ms var(--ease-out),
    background-color 150ms var(--ease-out);
}

.preset:hover {
  border-color: var(--line-strong);
  color: var(--ink);
}

.preset.current {
  border-color: var(--line-strong);
  background: var(--surface-2);
  color: var(--ink);
  font-weight: 500;
}
</style>
