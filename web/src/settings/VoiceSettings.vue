<script setup lang="ts">
import { Mic } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import {
  VOICE_MODEL_PROVIDERS,
  VOICE_MODELS,
  VOICE_PROVIDER_NAMES,
  VOICE_PROVIDERS,
  type VoiceModel,
  type VoiceProvider,
} from '../../../src/core/types';
import StateMessage from '../components/StateMessage.vue';
import { saveVoice, voice, voiceReady } from '../composables/voice';
import ApiKeyField from './ApiKeyField.vue';
import ChoiceCards from './ChoiceCards.vue';
import KeywordsField from './KeywordsField.vue';
import SettingsCard from './SettingsCard.vue';
import SettingsSection from './SettingsSection.vue';

// Voice dictation: the model that writes recordings down, the keywords to spell right, and the API key of each
// provider, kept by the server. Each change saves at once.
const MODELS: Record<VoiceModel, { name: string; pitch: string }> = {
  'voxtral-mini-transcribe-3': { name: 'Voxtral Mini', pitch: 'Fast, cheap, good at French' },
  'voxtral-small-transcribe-3': { name: 'Voxtral Small', pitch: "Mistral's most accurate" },
  'gpt-transcribe': { name: 'GPT Transcribe', pitch: "OpenAI's current model" },
};

const CONSOLES: Record<VoiceProvider, { url: string; label: string }> = {
  mistral: { url: 'https://console.mistral.ai/api-keys', label: 'console.mistral.ai' },
  openai: { url: 'https://platform.openai.com/api-keys', label: 'platform.openai.com' },
};

const modelChoices = VOICE_MODELS.map((model) => ({
  value: model,
  ...MODELS[model],
  by: VOICE_PROVIDER_NAMES[VOICE_MODEL_PROVIDERS[model]],
}));

const settings = computed(() => voice.data.value);
const saving = ref(false);

// The provider whose key the chosen model waits for, null once dictation can run.
const missing = computed(() =>
  settings.value && !voiceReady.value ? VOICE_MODEL_PROVIDERS[settings.value.model] : null,
);

async function chooseModel(model: VoiceModel): Promise<void> {
  saving.value = true;
  await saveVoice({ model });
  saving.value = false;
}
</script>

<template>
  <SettingsCard title="Voice dictation" :state="{ label: voiceReady ? 'On' : 'Off', on: voiceReady }">
    <template #icon><Mic /></template>
    <template #intro>
      Speak instead of typing. A microphone shows in the quick add bar, the new ticket popup, comments and descriptions:
      press it, talk, press it again, and the model below writes down what you said.
    </template>

    <StateMessage v-if="voice.error.value && !settings" title="Could not load the settings" tone="error">
      {{ voice.error.value }}
    </StateMessage>
    <div v-else-if="!settings" class="skeleton block" />

    <template v-else>
      <SettingsSection title="Model">
        <template #description>
          The one that writes down what you say. All cost less than half a cent per minute of speech.
        </template>
        <ChoiceCards
          :choices="modelChoices"
          :chosen="settings.model"
          label="Model"
          :saving="saving"
          @choose="chooseModel"
        />
        <span v-if="missing" class="nudge">
          {{ MODELS[settings.model].name }} needs a key from {{ VOICE_PROVIDER_NAMES[missing] }}: paste it below to
          dictate.
        </span>
      </SettingsSection>

      <SettingsSection title="Keywords">
        <template #description>
          The words you say often that a dictionary does not know: names, products, jargon. They go along with each
          dictation, with the names of your apps and their tags, so they come back spelled right.
        </template>
        <KeywordsField :keywords="settings.keywords" />
      </SettingsSection>

      <SettingsSection title="API keys">
        <template #description>
          Only the key of the chosen model is used. Keys stay on this machine, in Docket's <code>.env</code> file: the
          browser never sees them.
        </template>
        <div class="keys">
          <template v-for="provider in VOICE_PROVIDERS" :key="provider">
            <span :class="['provider', { needed: missing === provider }]">{{ VOICE_PROVIDER_NAMES[provider] }}</span>
            <ApiKeyField :provider="provider" :key-hint="settings.keyHints[provider]" />
            <a class="console" :href="CONSOLES[provider].url" target="_blank" rel="noreferrer">
              {{ CONSOLES[provider].label }}
            </a>
          </template>
        </div>
      </SettingsSection>
    </template>
  </SettingsCard>
</template>

<style scoped>
.block {
  height: 140px;
  border-radius: var(--radius-sm);
}

.nudge {
  color: var(--amber);
  font-size: var(--text-xs);
  line-height: 1.5;
}

.keys {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--s2) var(--s4);
}

.provider {
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 600;
}

.provider.needed {
  color: var(--amber);
}

.console {
  justify-self: end;
  color: var(--accent);
  font-size: var(--text-xs);
}
</style>
