<script setup lang="ts">
import { ChevronDown, Sparkles } from 'lucide-vue-next';
import { HELPER_EFFORTS, HELPERS, RECOMMENDED_HELPERS, type Helper } from '../../../src/core/helper-rules';
import { AGENT_MODEL_NAMES, AGENT_MODELS, type AgentLaunch } from '../../../src/core/types';
import OptionMenu from '../components/OptionMenu.vue';
import StateMessage from '../components/StateMessage.vue';
import { useResource } from '../composables/resource';
import { attempt } from '../composables/toast';
import { EFFORT_LABELS, modelTone } from '../lib/agent-setup';
import { fetchHelperSetups, updateHelperSetup } from '../lib/api';
import SettingsCard from './SettingsCard.vue';
import SettingsSection from './SettingsSection.vue';

// The helpers: the short questions Stripbay asks a model by itself, beside the agents. Each has its model and its
// effort, the recommended ones until the owner picks others, to spend less or to get better answers: the menus mark
// what is recommended. A choice saves at once, and holds from the next question on.
const setups = useResource(fetchHelperSetups);

async function save(helper: Helper, change: Partial<AgentLaunch>): Promise<void> {
  const current = setups.data.value;
  if (!current) return;
  const setup = { ...current[helper], ...change };
  setups.data.value = { ...current, [helper]: setup };
  await attempt(() => updateHelperSetup(helper, setup));
  await setups.reload();
}

function modelOptions(helper: Helper) {
  return AGENT_MODELS.map((model) => ({
    value: model,
    label: recommended(AGENT_MODEL_NAMES[model], model === RECOMMENDED_HELPERS[helper].model),
  }));
}

function effortOptions(helper: Helper) {
  return HELPER_EFFORTS.map((effort) => ({
    value: effort,
    label: recommended(EFFORT_LABELS[effort], effort === RECOMMENDED_HELPERS[helper].effort),
  }));
}

function recommended(label: string, is: boolean): string {
  return is ? `${label} · recommended` : label;
}
</script>

<script lang="ts">
// What each helper does, on one line.
const ABOUT: Record<Helper, { title: string; does: string }> = {
  rewrite: { title: 'Ticket rewrite', does: 'Turns the line you type into a ticket.' },
  conclusion: { title: 'Conclusion', does: 'Lists the side effects of a closed ticket.' },
  explanation: { title: 'Command explanation', does: 'Explains a command before you allow it.' },
  branch: { title: 'Branch name', does: "Names a ticket's branch, in English." },
};
</script>

<template>
  <SettingsCard title="Helper models">
    <template #icon><Sparkles /></template>
    <template #intro>The models Stripbay calls on its own.</template>

    <StateMessage v-if="setups.error.value && !setups.data.value" title="Could not load the settings" tone="error">
      {{ setups.error.value }}
    </StateMessage>
    <div v-else-if="!setups.data.value" class="skeleton block" />

    <template v-else>
      <SettingsSection v-for="helper in HELPERS" :key="helper" :title="ABOUT[helper].title">
        <template #description>{{ ABOUT[helper].does }}</template>
        <template #control>
          <div class="setup">
            <OptionMenu
              :options="modelOptions(helper)"
              :model-value="setups.data.value[helper].model"
              :label="`Model of the ${ABOUT[helper].title.toLowerCase()}`"
              @select="save(helper, { model: $event })"
            >
              <template #trigger>
                <span :class="['chip', 'toned', modelTone(setups.data.value[helper].model)]">
                  {{ AGENT_MODEL_NAMES[setups.data.value[helper].model] }}<ChevronDown />
                </span>
              </template>
            </OptionMenu>
            <OptionMenu
              :options="effortOptions(helper)"
              :model-value="setups.data.value[helper].effort"
              :label="`Effort of the ${ABOUT[helper].title.toLowerCase()}`"
              @select="save(helper, { effort: $event })"
            >
              <template #trigger>
                <span class="chip effort">{{ EFFORT_LABELS[setups.data.value[helper].effort] }}<ChevronDown /></span>
              </template>
            </OptionMenu>
          </div>
        </template>
      </SettingsSection>
    </template>
  </SettingsCard>
</template>

<style scoped>
.block {
  height: 240px;
  border-radius: var(--radius-sm);
}

.setup {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--s2);
}

/* One width per column, whatever is chosen: the menus line up from a helper to the next. */
.chip {
  justify-content: space-between;
  width: 104px;
  padding: 0 6px 0 10px;
}

.chip.effort {
  width: 88px;
}
</style>
