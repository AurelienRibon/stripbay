<script setup lang="ts">
import { ChevronDown, Play } from 'lucide-vue-next';
import { ref, watch } from 'vue';
import {
  AGENT_EFFORTS,
  AGENT_MODELS,
  type AgentEffort,
  type AgentLaunch,
  type AgentModel,
  type TicketDetail,
} from '../../../src/core/types';
import OptionMenu from '../components/OptionMenu.vue';
import { requestRefresh } from '../composables/live';
import { attempt, showToast } from '../composables/toast';
import { launchAgent } from '../lib/api';

// Starts a Claude Code agent on the ticket, with the model and the effort picked here. The choice is kept
// for the next ticket.
const props = defineProps<{ ticket: TicketDetail }>();

const choice = ref(storedChoice());
const launching = ref(false);

watch(choice, (value) => localStorage.setItem(STORAGE_KEY, JSON.stringify(value)), { deep: true });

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
  <div class="launcher">
    <button type="button" class="btn btn-primary launch" :disabled="launching" @click="launch">
      <Play />
      {{ launching ? 'Launching…' : 'Launch agent' }}
    </button>
    <div class="with">
      <OptionMenu :options="MODELS" :model-value="choice.model" label="Model" @select="choice.model = $event">
        <template #trigger>
          <span class="pick">{{ MODEL_LABELS[choice.model] }}<ChevronDown /></span>
        </template>
      </OptionMenu>
      <OptionMenu :options="EFFORTS" :model-value="choice.effort" label="Effort" @select="choice.effort = $event">
        <template #trigger>
          <span class="pick">{{ choice.effort }} effort<ChevronDown /></span>
        </template>
      </OptionMenu>
    </div>
  </div>
</template>

<script lang="ts">
const STORAGE_KEY = 'docket-agent';
const DEFAULT: AgentLaunch = { model: 'opus', effort: 'high' };

const MODEL_LABELS: Record<AgentModel, string> = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable' };
const MODELS = AGENT_MODELS.map((value) => ({ value, label: MODEL_LABELS[value] }));
const EFFORTS = AGENT_EFFORTS.map((value) => ({ value, label: value }));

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
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.launch {
  align-self: stretch;
}

.with {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: -6px;
}

.pick {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 24px;
  padding: 0 6px;
  border-radius: var(--radius-xs);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 500;
  transition: background-color 150ms var(--ease-out);
}

.pick:hover {
  background: color-mix(in srgb, var(--ink) 6%, transparent);
  color: var(--ink);
}

.pick svg {
  width: 12px;
  height: 12px;
  color: var(--ink-3);
}
</style>
