<script setup lang="ts">
import { Mic } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { VOICE_MODELS, type VoiceModel, type VoicePatch } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import StateMessage from '../components/StateMessage.vue';
import { attempt } from '../composables/toast';
import { voice, voiceReady } from '../composables/voice';
import { updateVoiceSettings } from '../lib/api';

// Voice dictation: the Mistral key the server writes recordings down with, and its model. Each change saves at once.
const MODELS: Record<VoiceModel, { name: string; pitch: string }> = {
  'voxtral-mini-transcribe-3': { name: 'Voxtral Mini', pitch: 'Fast, cheap, good at French' },
  'voxtral-small-transcribe-3': { name: 'Voxtral Small', pitch: "Mistral's most accurate" },
};

const settings = computed(() => voice.data.value);
const newKey = ref('');
const replacing = ref(false);
const removing = ref(false); // asking before the key goes
const saving = ref(false);

const keyFormShown = computed(() => replacing.value || !settings.value?.keyHint);

async function saveKey(): Promise<void> {
  if (!newKey.value.trim()) return;
  if (!(await save({ apiKey: newKey.value }))) return;
  newKey.value = '';
  replacing.value = false;
}

async function removeKey(): Promise<void> {
  if (await save({ apiKey: null })) removing.value = false;
}

function cancelReplace(): void {
  newKey.value = '';
  replacing.value = false;
}

async function save(patch: VoicePatch): Promise<boolean> {
  saving.value = true;
  const saved = await attempt(() => updateVoiceSettings(patch));
  if (saved) await voice.reload();
  saving.value = false;
  return saved !== null;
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
          descriptions: press it, talk, press it again, and Mistral writes down what you said.
        </p>
      </div>
    </header>

    <StateMessage v-if="voice.error.value && !settings" title="Could not load the settings" tone="error">
      {{ voice.error.value }}
    </StateMessage>
    <div v-else-if="!settings" class="skeleton block" />

    <template v-else>
      <div class="row">
        <span class="label">Mistral API key</span>
        <form v-if="keyFormShown" class="key-form" @submit.prevent="saveKey">
          <input
            v-model="newKey"
            type="password"
            class="field mono"
            placeholder="Paste a key"
            aria-label="Mistral API key"
            autocomplete="off"
            spellcheck="false"
          />
          <button type="submit" class="btn btn-primary" :disabled="!newKey.trim() || saving">Save</button>
          <button v-if="replacing" type="button" class="btn btn-ghost" @click="cancelReplace">Cancel</button>
        </form>
        <div v-else class="key-set">
          <code class="key">••••••••{{ settings.keyHint }}</code>
          <button type="button" class="btn btn-sm" @click="replacing = true">Replace</button>
          <button type="button" class="btn btn-sm btn-ghost btn-danger" @click="removing = true">Remove</button>
        </div>
        <span class="hint">
          Create one on
          <a href="https://console.mistral.ai/api-keys" target="_blank" rel="noreferrer">console.mistral.ai</a>. It
          stays on this machine, in Docket's <code>.env</code> file: the browser never sees it.
        </span>
      </div>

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
            @click="save({ model })"
          >
            <span class="dot" />
            <span class="name">{{ MODELS[model].name }}</span>
            <span class="pitch">{{ MODELS[model].pitch }}</span>
          </button>
        </div>
        <span class="hint">
          Both cost less than half a cent per minute of speech. The names of your apps and their tags go along, so they
          come back spelled right.
        </span>
      </div>
    </template>
  </section>

  <ConfirmDialog
    :open="removing"
    title="Remove the Mistral key?"
    confirm-label="Remove"
    :busy="saving"
    @confirm="removeKey"
    @cancel="removing = false"
  >
    The microphones go away until a key is set again. Mistral shows a key only once: keep a copy to set it back.
  </ConfirmDialog>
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

.hint a {
  color: var(--accent);
}

.key-form,
.key-set {
  display: flex;
  align-items: center;
  gap: var(--s2);
}

.key-form .field {
  max-width: 360px;
  font-size: var(--text-sm);
}

.key {
  margin-right: var(--s2);
  color: var(--ink-2);
  font-size: var(--text-sm);
  letter-spacing: 0.04em;
}

.models {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 220px));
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

.pitch {
  color: var(--ink-3);
  font-size: var(--text-xs);
}
</style>
