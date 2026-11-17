<script setup lang="ts">
import { computed, ref } from 'vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';

// An API key from one provider (`name`): a field to paste it in, or its last characters once set, to replace or
// remove it. Each change saves at once through `save`, null removing the key; `removal` says what stops without it.
const props = defineProps<{
  name: string;
  keyHint: string | null;
  removal: string;
  save: (apiKey: string | null) => Promise<boolean>;
}>();

const newKey = ref('');
const replacing = ref(false);
const removing = ref(false); // asking before the key goes
const saving = ref(false);

const formShown = computed(() => replacing.value || !props.keyHint);

async function saveKey(): Promise<void> {
  if (!newKey.value.trim()) return;
  if (!(await persist(newKey.value))) return;
  newKey.value = '';
  replacing.value = false;
}

async function removeKey(): Promise<void> {
  if (await persist(null)) removing.value = false;
}

function cancelReplace(): void {
  newKey.value = '';
  replacing.value = false;
}

async function persist(apiKey: string | null): Promise<boolean> {
  saving.value = true;
  const saved = await props.save(apiKey);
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
      {{ removal }} {{ name }} shows a key only once: keep a copy to set it back.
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
