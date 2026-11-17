<script setup lang="ts">
import { Bot, Plus, X } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { AGENT_MODEL_NAMES, type AgentLaunch } from '../../../src/core/types';
import StateMessage from '../components/StateMessage.vue';
import { agentPresets, saveAgentPresets } from '../composables/agentPresets';
import { vTooltip } from '../composables/tooltip';
import { EFFORT_LABELS, modelTone, setupLabel } from '../lib/agent-setup';
import AgentSliders from '../ticket/AgentSliders.vue';
import SettingsCard from './SettingsCard.vue';
import SettingsSection from './SettingsSection.vue';

// The presets of the agent launcher: the cross removes one, the sliders and their button add one. Each change saves
// at once.
const presets = computed(() => agentPresets.data.value);
const draft = ref<AgentLaunch>({ model: 'claude-opus-5-5', effort: 'high' });
const saving = ref(false);

const taken = computed(() => presets.value?.some((preset) => sameSetup(preset, draft.value)) ?? false);

function add(): void {
  void save([...(presets.value ?? []), { ...draft.value }]);
}

function remove(removed: AgentLaunch): void {
  void save((presets.value ?? []).filter((preset) => !sameSetup(preset, removed)));
}

async function save(next: AgentLaunch[]): Promise<void> {
  saving.value = true;
  await saveAgentPresets(next);
  saving.value = false;
}

function sameSetup(a: AgentLaunch, b: AgentLaunch): boolean {
  return a.model === b.model && a.effort === b.effort;
}
</script>

<template>
  <SettingsCard title="Agents">
    <template #icon><Bot /></template>
    <template #intro>
      <strong>Launch agent</strong>, on a ticket, opens a card to set the model and the effort the agent runs on. Its
      presets set both in one click.
    </template>

    <StateMessage v-if="agentPresets.error.value && !presets" title="Could not load the settings" tone="error">
      {{ agentPresets.error.value }}
    </StateMessage>
    <div v-else-if="!presets" class="skeleton block" />

    <SettingsSection v-else title="Presets">
      <template #description> As many as you like: the card shows them three to a row, by model then effort. </template>
      <ul v-if="presets.length" class="presets" aria-label="Presets">
        <li
          v-for="preset in presets"
          :key="`${preset.model} ${preset.effort}`"
          :class="['preset', modelTone(preset.model)]"
          v-tooltip="`${AGENT_MODEL_NAMES[preset.model]}, ${EFFORT_LABELS[preset.effort]} effort`"
        >
          {{ setupLabel(preset) }}
          <button type="button" :aria-label="`Remove ${setupLabel(preset)}`" :disabled="saving" @click="remove(preset)">
            <X />
          </button>
        </li>
      </ul>
      <p v-else class="none">No preset: the card shows only its sliders.</p>

      <form class="add" @submit.prevent="add">
        <AgentSliders v-model="draft" />
        <button type="submit" class="btn" :disabled="taken || saving">
          <template v-if="taken">{{ setupLabel(draft) }} is a preset already</template>
          <template v-else><Plus />Add {{ setupLabel(draft) }}</template>
        </button>
      </form>
    </SettingsSection>
  </SettingsCard>
</template>

<style scoped>
.block {
  height: 140px;
  border-radius: var(--radius-sm);
}

.presets {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--s2);
  max-width: 480px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.preset {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2px;
  height: 30px;
  padding: 0 4px 0 10px;
  border: 1px solid color-mix(in srgb, var(--tone) 30%, var(--line));
  border-radius: var(--radius-sm);
  background: var(--tone-soft);
  color: var(--ink);
  font-size: var(--text-sm);
  font-weight: 500;
  white-space: nowrap;
}

.preset button {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--ink-3);
  cursor: pointer;
}

.preset button:hover {
  background: color-mix(in srgb, var(--ink) 10%, transparent);
  color: var(--ink);
}

.preset button:disabled {
  cursor: progress;
}

.preset svg {
  width: 12px;
  height: 12px;
}

.none {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.add {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  max-width: 360px;
  padding: var(--s3);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--canvas);
}

.add .btn {
  align-self: flex-start;
}
</style>
