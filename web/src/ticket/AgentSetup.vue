<script setup lang="ts">
import { computed } from 'vue';
import { AGENT_MODEL_NAMES, type AgentLaunch } from '../../../src/core/types';
import { agentPresets } from '../composables/agentPresets';
import { vTooltip } from '../composables/tooltip';
import { EFFORT_LABELS, setupLabel } from '../lib/agent-setup';
import AgentSliders from './AgentSliders.vue';

// The card that sets the model and the effort of an agent, with the presets chosen in Settings one click away. What
// it is for goes below them, in the slot: the launch button of a ticket, the choice made for a new one.
// `preset`: a preset was clicked, a choice made in one go that the card's owner may act on at once.
const choice = defineModel<AgentLaunch>({ required: true });
const emit = defineEmits<{ preset: [] }>();

const presets = computed(() => agentPresets.data.value ?? []);

function isChosen(preset: AgentLaunch): boolean {
  return preset.model === choice.value.model && preset.effort === choice.value.effort;
}

function choose(preset: AgentLaunch): void {
  choice.value = { ...preset };
  emit('preset');
}
</script>

<template>
  <section class="setup">
    <AgentSliders v-model="choice" />

    <div v-if="presets.length" class="presets">
      <button
        v-for="preset in presets"
        :key="`${preset.model} ${preset.effort}`"
        type="button"
        :class="['preset', { current: isChosen(preset) }]"
        :aria-pressed="isChosen(preset)"
        v-tooltip="`${AGENT_MODEL_NAMES[preset.model]}, ${EFFORT_LABELS[preset.effort]} effort`"
        @click="choose(preset)"
      >
        {{ setupLabel(preset) }}
      </button>
    </div>

    <slot />
  </section>
</template>

<style scoped>
.setup {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s3);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-md);
}

/* Quiet and all alike: none says it is better than another. Three to a row, as many rows as it takes. */
.presets {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
}

.preset {
  height: 24px;
  padding: 0 2px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: none;
  color: var(--ink-3);
  font-size: 11px;
  letter-spacing: -0.02em; /* "Sonnet Medium" fits a third of the narrowest card */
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
