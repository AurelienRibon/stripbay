<script setup lang="ts">
import { computed, ref } from 'vue';
import { AGENT_MODEL_NAMES, type AgentLaunch } from '../../../src/core/types';
import CardPopover from '../components/CardPopover.vue';
import { KEYS, keyTip } from '../composables/keyTip';
import { vTooltip } from '../composables/tooltip';
import { EFFORT_LABELS, modelTone, setupLabel } from '../lib/agent-setup';
import AgentSetup from '../ticket/AgentSetup.vue';

// The model and the effort the agent of the chat answers with, on a chip that opens the card of the launcher.
// A choice holds from the next message on, for every page: the server keeps it.
const props = defineProps<{ agent: AgentLaunch }>();
const emit = defineEmits<{ pick: [agent: AgentLaunch] }>();

const draft = ref<AgentLaunch>({ ...props.agent });
const tip = computed(() => {
  const { model, effort } = props.agent;
  const about = `Answers with ${AGENT_MODEL_NAMES[model]}, ${EFFORT_LABELS[effort]} effort.`;
  return keyTip([{ keys: [KEYS.click], action: 'Change the model or the effort' }], about);
});

function open(toggle: () => void): void {
  draft.value = { ...props.agent };
  toggle();
}

function pick(close: () => void): void {
  emit('pick', { ...draft.value });
  close();
}
</script>

<template>
  <CardPopover label="Model and effort of the agent">
    <template #trigger="{ open: shown, toggle }">
      <button
        type="button"
        :class="['chip', 'toned', 'answers-with', modelTone(agent.model)]"
        aria-haspopup="dialog"
        :aria-expanded="shown"
        v-tooltip="tip"
        @click="open(toggle)"
      >
        {{ setupLabel(agent) }}
      </button>
    </template>
    <template #default="{ close }">
      <AgentSetup v-model="draft" @preset="pick(close)">
        <button type="button" class="btn btn-primary" @click="pick(close)">Answer with {{ setupLabel(draft) }}</button>
      </AgentSetup>
    </template>
  </CardPopover>
</template>

<style scoped>
.answers-with {
  height: 22px;
  padding: 0 8px;
  font-size: var(--text-xs);
  cursor: pointer;
}
</style>
