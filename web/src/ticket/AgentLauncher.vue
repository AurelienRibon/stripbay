<script setup lang="ts">
import { ChevronDown, Play } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import {
  AGENT_EFFORTS,
  AGENT_MODEL_NAMES,
  AGENT_MODELS,
  type AgentEffort,
  type AgentLaunch,
  type TicketDetail,
} from '../../../src/core/types';
import OptionMenu from '../components/OptionMenu.vue';
import { requestRefresh } from '../composables/live';
import { attempt, showToast } from '../composables/toast';
import { launchAgent } from '../lib/api';

// Starts a Claude Code agent on the ticket, on the model and at the effort set here: the card says all of
// what will run. The choice is kept for the next ticket.
const props = defineProps<{ ticket: TicketDetail }>();

const choice = ref(storedChoice());
const launching = ref(false);

watch(choice, (value) => localStorage.setItem(STORAGE_KEY, JSON.stringify(value)), { deep: true });

// The slider moves over the efforts by their rank.
const level = computed({
  get: () => AGENT_EFFORTS.indexOf(choice.value.effort),
  set: (rank: number) => (choice.value.effort = AGENT_EFFORTS[rank] ?? DEFAULT.effort),
});
const heat = computed(() => ({ '--ratio': level.value / LAST, '--heat': EFFORT_COLORS[choice.value.effort] }));

function isChosen(preset: Preset): boolean {
  return preset.model === choice.value.model && preset.effort === choice.value.effort;
}

async function launch(): Promise<void> {
  launching.value = true;
  const launched = await attempt(() => launchAgent(props.ticket.id, choice.value));
  launching.value = false;
  if (!launched) return;
  showToast(`Agent launched on ${props.ticket.id}`);
  requestRefresh();
}
</script>

<template>
  <section class="launcher" :style="heat">
    <div class="row">
      <span class="name">Model</span>
      <OptionMenu :options="MODELS" :model-value="choice.model" label="Change model" @select="choice.model = $event">
        <template #trigger>
          <span class="chip">{{ AGENT_MODEL_NAMES[choice.model] }}<ChevronDown /></span>
        </template>
      </OptionMenu>
    </div>

    <div class="effort">
      <div class="row">
        <label class="name" :for="`effort-${ticket.id}`">Effort</label>
        <span class="level">{{ EFFORT_LABELS[choice.effort] }}</span>
      </div>
      <input
        :id="`effort-${ticket.id}`"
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
          @click="choice.effort = effort"
        >
          {{ EFFORT_LABELS[effort] }}
        </button>
      </div>
    </div>

    <div class="presets">
      <button
        v-for="preset in PRESETS"
        :key="preset.label"
        type="button"
        :class="['preset', { current: isChosen(preset) }]"
        :style="{ '--mark': EFFORT_COLORS[preset.effort] }"
        :aria-pressed="isChosen(preset)"
        :title="`${AGENT_MODEL_NAMES[preset.model]}, ${EFFORT_LABELS[preset.effort]} effort`"
        @click="choice = { model: preset.model, effort: preset.effort }"
      >
        {{ preset.label }}
      </button>
    </div>

    <button type="button" class="btn btn-primary launch" :disabled="launching" @click="launch">
      <Play />
      {{ launching ? 'Launching…' : 'Launch agent' }}
    </button>
  </section>
</template>

<script lang="ts">
const STORAGE_KEY = 'docket-agent';
const DEFAULT: AgentLaunch = { model: 'claude-opus-5-5', effort: 'high' };
const LAST = AGENT_EFFORTS.length - 1;

const MODELS = AGENT_MODELS.map((value) => ({ value, label: AGENT_MODEL_NAMES[value] }));

// The setups used most, one click away: picking one only sets the card, it launches nothing.
interface Preset extends AgentLaunch {
  label: string;
}

const PRESETS: Preset[] = [
  { label: 'Fable Medium', model: 'claude-fable-5-2', effort: 'medium' },
  { label: 'Fable High', model: 'claude-fable-5-2', effort: 'high' },
  { label: 'Opus X-High', model: 'claude-opus-5-5', effort: 'xhigh' },
];

const EFFORT_LABELS: Record<AgentEffort, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'X-High',
  max: 'Max',
};

// The slider heats up with the effort: the track shows these in a row, up to the level chosen.
const EFFORT_COLORS: Record<AgentEffort, string> = {
  low: 'var(--green)',
  medium: 'var(--teal)',
  high: 'var(--amber)',
  xhigh: 'var(--red)',
  max: 'var(--violet)',
};

// The last choice, or the default when there is none or it names a model or an effort that is gone.
function storedChoice(): AgentLaunch {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) return { ...DEFAULT };
    const model = 'model' in value ? AGENT_MODELS.find((known) => known === value.model) : undefined;
    const effort = 'effort' in value ? AGENT_EFFORTS.find((known) => known === value.effort) : undefined;
    return { model: model ?? DEFAULT.model, effort: effort ?? DEFAULT.effort };
  } catch {
    return { ...DEFAULT };
  }
}
</script>

<style scoped>
.launcher {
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

/* Quiet links, each underlined in the color its effort takes on the slider. */
.presets {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--s1) var(--s4);
}

.preset {
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--ink-3);
  font-size: var(--text-xs);
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, var(--mark) 45%, transparent);
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  cursor: pointer;
  transition:
    color 150ms var(--ease-out),
    text-decoration-color 150ms var(--ease-out);
}

.preset:hover,
.preset.current {
  color: var(--ink);
  text-decoration-color: var(--mark);
}

.preset.current {
  text-decoration-thickness: 2px;
}

.launch {
  align-self: stretch;
}
</style>
