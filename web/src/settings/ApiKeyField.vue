<script setup lang="ts">
import { computed, ref } from 'vue';
import { VOICE_PROVIDER_NAMES, type VoiceProvider } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { saveVoice } from '../composables/voice';

// The API key of one dictation provider: a field to paste it in, or its last characters once set, to replace or
// remove it. Each change saves at once.
const props = defineProps<{ provider: VoiceProvider; keyHint: string | null }>();

const name = computed(() => VOICE_PROVIDER_NAMES[props.provider]);
const newKey = ref('');
const replacing = ref(false);
const removing = ref(false); // asking before the key goes
const saving = ref(false);

const formShown = computed(() => replacing.value || !props.keyHint);

async function saveKey(): Promise<void> {
  if (!newKey.value.trim()) return;
  if (!(await save(newKey.value))) return;
  newKey.value = '';
  replacing.value = false;
}

async function removeKey(): Promise<void> {
  if (await save(null)) removing.value = false;
}

function cancelReplace(): void {
  newKey.value = '';
  replacing.value = false;
}

async function save(apiKey: string | null): Promise<boolean> {
  saving.value = true;
  const saved = await saveVoice({ apiKeys: { [props.provider]: apiKey } });
  saving.value = false;
  return saved;
}
</script>

<template>
  <div class="api-key">
    <form v-if="formShown" class="key-form" @submit.prevent="saveKey">
      <input
        v-model="newKey"
        type="password"
        class="field mono"
        placeholder="Paste a key"
        :aria-label="`${name} API key`"
        autocomplete="off"
        spellcheck="false"
      />
      <button type="submit" class="btn btn-primary" :disabled="!newKey.trim() || saving">Save</button>
      <button v-if="replacing" type="button" class="btn btn-ghost" @click="cancelReplace">Cancel</button>
    </form>
    <div v-else class="key-set">
      <code class="key">••••••••{{ keyHint }}</code>
      <button type="button" class="btn btn-sm" @click="replacing = true">Replace</button>
      <button type="button" class="btn btn-sm btn-ghost btn-danger" @click="removing = true">Remove</button>
    </div>

    <ConfirmDialog
      :open="removing"
      :title="`Remove the ${name} key?`"
      confirm-label="Remove"
      :busy="saving"
      @confirm="removeKey"
      @cancel="removing = false"
    >
      Dictation with the models of {{ name }} stops until a key is set again. {{ name }} shows a key only once: keep a
      copy to set it back.
    </ConfirmDialog>
  </div>
</template>

<style scoped>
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
</style>
