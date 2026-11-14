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
import KeywordsField from './KeywordsField.vue';

// Voice dictation: the model that writes recordings down, the API key of each provider, kept by the server, and the
// keywords to spell right. Each change saves at once.
const MODELS: Record<VoiceModel, { name: string; pitch: string }> = {
  'voxtral-mini-transcribe-3': { name: 'Voxtral Mini', pitch: 'Fast, cheap, good at French' },
  'voxtral-small-transcribe-3': { name: 'Voxtral Small', pitch: "Mistral's most accurate" },
  'gpt-transcribe': { name: 'GPT Transcribe', pitch: "OpenAI's current model" },
};

const CONSOLES: Record<VoiceProvider, { url: string; label: string }> = {
  mistral: { url: 'https://console.mistral.ai/api-keys', label: 'console.mistral.ai' },
  openai: { url: 'https://platform.openai.com/api-keys', label: 'platform.openai.com' },
};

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
  <section class="card" aria-labelledby="voice-title">
    <header class="head">
      <span class="badge"><Mic /></span>
      <div class="intro">
        <h2 id="voice-title">
          Voice dictation
          <span :class="['state', { on: voiceReady }]">{{ voiceReady ? 'On' : 'Off' }}</span>
        </h2>
        <p>
          Speak instead of typing. A microphone shows in the quick add bar, the new ticket popup, comments and
          descriptions: press it, talk, press it again, and the model below writes down what you said.
        </p>
      </div>
    </header>

    <StateMessage v-if="voice.error.value && !settings" title="Could not load the settings" tone="error">
      {{ voice.error.value }}
    </StateMessage>
    <div v-else-if="!settings" class="skeleton block" />

    <template v-else>
      <div class="row">
        <span class="label">Model</span>
        <div class="models" role="radiogroup" aria-label="Model">
          <button
            v-for="model in VOICE_MODELS"
            :key="model"
            type="button"
            role="radio"
            :aria-checked="settings.model === model"
            :class="['model', { selected: settings.model === model }]"
            :disabled="saving"
            @click="chooseModel(model)"
          >
            <span class="dot" />
            <span class="name">
              {{ MODELS[model].name }}
              <span class="by">{{ VOICE_PROVIDER_NAMES[VOICE_MODEL_PROVIDERS[model]] }}</span>
            </span>
            <span class="pitch">{{ MODELS[model].pitch }}</span>
          </button>
        </div>
        <span v-if="missing" class="hint nudge">
          {{ MODELS[settings.model].name }} needs a key from {{ VOICE_PROVIDER_NAMES[missing] }}: paste it below to
          dictate.
        </span>
        <span v-else class="hint">All cost less than half a cent per minute of speech.</span>
      </div>

      <div class="row">
        <span class="label">API keys</span>
        <div class="keys">
          <template v-for="provider in VOICE_PROVIDERS" :key="provider">
            <span :class="['provider', { needed: missing === provider }]">{{ VOICE_PROVIDER_NAMES[provider] }}</span>
            <ApiKeyField :provider="provider" :key-hint="settings.keyHints[provider]" />
            <a class="console" :href="CONSOLES[provider].url" target="_blank" rel="noreferrer">
              {{ CONSOLES[provider].label }}
            </a>
          </template>
        </div>
        <span class="hint">
          Only the key of the chosen model is used. Keys stay on this machine, in Docket's <code>.env</code> file: the
          browser never sees them.
        </span>
      </div>

      <div class="row">
        <span class="label">Keywords</span>
        <KeywordsField :keywords="settings.keywords" />
        <span class="hint">
          The words you say often that a dictionary does not know: names, products, jargon. They go along with each
          dictation, with the names of your apps and their tags, so they come back spelled right.
        </span>
      </div>
    </template>
  </section>
</template>

<style scoped>
.card {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  padding: var(--s5) var(--s6) var(--s6);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.head {
  display: flex;
  gap: var(--s4);
}

.badge {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
  color: var(--accent);
}

.badge svg {
  width: 18px;
  height: 18px;
}

.intro h2 {
  display: flex;
  align-items: center;
  gap: var(--s2);
  font-size: var(--text-xl);
}

.intro p {
  max-width: 60ch;
  margin-top: 4px;
  color: var(--ink-2);
  line-height: 1.5;
}

.state {
  padding: 1px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 600;
}

.state.on {
  background: var(--green-soft);
  color: var(--green);
}

.block {
  height: 140px;
  border-radius: var(--radius-sm);
}

.row {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.label {
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 500;
}

.hint {
  color: var(--ink-3);
  font-size: var(--text-xs);
  line-height: 1.5;
}

.nudge {
  color: var(--amber);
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

.models {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--s2);
}

.model {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  column-gap: 10px;
  row-gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--ink-2);
  text-align: left;
  cursor: pointer;
  transition:
    border-color 150ms var(--ease-out),
    background-color 150ms var(--ease-out);
}

.model:hover {
  border-color: var(--line-strong);
}

.model.selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--ink);
}

.model:disabled {
  cursor: progress;
}

.dot {
  grid-row: span 2;
  width: 14px;
  height: 14px;
  border: 1.5px solid var(--line-strong);
  border-radius: 50%;
}

.selected .dot {
  border: 4px solid var(--accent);
}

.name {
  font-weight: 600;
}

.by {
  margin-left: 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.pitch {
  color: var(--ink-3);
  font-size: var(--text-xs);
}
</style>
