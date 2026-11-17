<script setup lang="ts">
import { AGENT_EFFORTS, AGENT_MODEL_NAMES, AGENT_MODELS, type AgentLaunch } from '../../../src/core/types';
import LevelSlider, { type Level } from '../components/LevelSlider.vue';
import { EFFORT_COLORS, EFFORT_LABELS, modelColor, modelFamily } from '../lib/agent-setup';

// The model and the effort of an agent, each on a slider from the lightest to the most powerful.
const choice = defineModel<AgentLaunch>({ required: true });
</script>

<template>
  <LevelSlider
    label="Model"
    :levels="MODELS"
    :model-value="choice.model"
    @update:model-value="choice = { ...choice, model: $event }"
  />
  <LevelSlider
    label="Effort"
    :levels="EFFORTS"
    :model-value="choice.effort"
    @update:model-value="choice = { ...choice, effort: $event }"
  />
</template>

<script lang="ts">
const MODELS: Level<AgentLaunch['model']>[] = AGENT_MODELS.map((model) => ({
  value: model,
  name: modelFamily(model),
  title: AGENT_MODEL_NAMES[model],
  color: modelColor(model),
}));

const EFFORTS: Level<AgentLaunch['effort']>[] = AGENT_EFFORTS.map((effort) => ({
  value: effort,
  name: EFFORT_LABELS[effort],
  color: EFFORT_COLORS[effort],
}));
</script>
