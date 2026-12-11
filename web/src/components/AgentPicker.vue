<script setup lang="ts">
import { Play } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { AGENT_EFFORTS, AGENT_MODEL_NAMES, AGENT_MODELS, type AgentLaunch } from '../../../src/core/types';
import { vTooltip } from '../composables/tooltip';
import { lastAgent, rememberAgent } from '../composables/ui-settings';
import { EFFORT_LABELS, modelTone, setupLabel } from '../lib/agent-setup';
import AgentSetup from '../ticket/AgentSetup.vue';
import CardPopover from './CardPopover.vue';
import SteadyLabel from './SteadyLabel.vue';

// The agent the server launches on the ticket being added, once a language model has rewritten it. None unless
// one is picked: the card on the chip starts from the one picked, else from the last setup launched. `picked`: the
// card closed on a choice (a preset clicked is one), the add bar takes the focus back so Enter adds the ticket.
const agent = defineModel<AgentLaunch | null>({ required: true });
const emit = defineEmits<{ picked: [] }>();

// Every label the chip can show, so picking an agent does not resize it.
const CHIP_LABELS = [
  'No agent',
  ...AGENT_MODELS.flatMap((model) => AGENT_EFFORTS.map((effort) => setupLabel({ model, effort }))),
];

const draft = ref(lastAgent());
const title = computed(() =>
  agent.value
    ? `${AGENT_MODEL_NAMES[agent.value.model]}, ${EFFORT_LABELS[agent.value.effort]} effort: launched once the ticket is added`
    : 'Launch an agent once the ticket is added',
);

function open(toggle: () => void): void {
  draft.value = agent.value ? { ...agent.value } : lastAgent();
  toggle();
}

function pick(close: () => void): void {
  agent.value = { ...draft.value };
  rememberAgent(draft.value);
  close();
  emit('picked');
}

function clear(close: () => void): void {
  agent.value = null;
  close();
  emit('picked');
}
</script>

<template>
  <CardPopover label="Agent to launch once the ticket is added">
    <template #trigger="{ open: shown, toggle }">
      <button
        type="button"
        :class="['chip', 'picker', agent ? ['toned', modelTone(agent.model)] : 'none', { shown }]"
        aria-haspopup="dialog"
        :aria-expanded="shown"
        v-tooltip="title"
        @click="open(toggle)"
      >
        <SteadyLabel :label="agent ? setupLabel(agent) : 'No agent'" :labels="CHIP_LABELS"><Play /></SteadyLabel>
      </button>
    </template>
    <template #default="{ close }">
      <AgentSetup v-model="draft" @preset="pick(close)">
        <div class="actions">
          <button type="button" class="btn" @click="clear(close)">No agent</button>
          <button type="button" class="btn btn-primary" @click="pick(close)"><Play />Launch once added</button>
        </div>
      </AgentSetup>
    </template>
  </CardPopover>
</template>

<style scoped>
.picker {
  cursor: pointer;
}

.picker.none svg {
  color: var(--ink-3);
}

.picker.shown:not(.toned) {
  background: var(--surface-2);
}

.actions {
  display: flex;
  gap: 6px;
}

.actions .btn {
  flex: 1 1 auto;
}
</style>
