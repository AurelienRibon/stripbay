<script setup lang="ts">
import { Settings2, TriangleAlert } from 'lucide-vue-next';
import { computed } from 'vue';
import StateMessage from '../components/StateMessage.vue';
import { anthropicKeyMissing, general, saveGeneral } from '../composables/general';
import ApiKeyField from './ApiKeyField.vue';
import SettingsCard from './SettingsCard.vue';
import SettingsSection from './SettingsSection.vue';

// What Docket as a whole runs on: the Anthropic key of its own calls to Claude. Without one the key stands out, as
// the link to Settings does in the sidebar.
const settings = computed(() => general.data.value);

function saveKey(apiKey: string | null): Promise<boolean> {
  return saveGeneral({ anthropicApiKey: apiKey });
}
</script>

<template>
  <SettingsCard title="General">
    <template #icon><Settings2 /></template>
    <template #intro>Docket calls Claude itself, on a key apart from your agents.</template>

    <StateMessage v-if="general.error.value && !settings" title="Could not load the settings" tone="error">
      {{ general.error.value }}
    </StateMessage>
    <div v-else-if="!settings" class="skeleton block" />

    <SettingsSection v-else title="Anthropic API key">
      <template #description>Sonnet rewrites each new ticket from what you typed, Haiku names its branch.</template>
      <div :class="['key', { missing: anthropicKeyMissing }]">
        <p v-if="anthropicKeyMissing" class="nudge"><TriangleAlert />No key yet: new tickets stay as you typed them.</p>
        <div class="row">
          <ApiKeyField
            name="Anthropic"
            :key-hint="settings.anthropicKeyHint"
            removal="New tickets stay as typed until a key is set again."
            :save="saveKey"
          />
          <a class="console" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">
            platform.claude.com
          </a>
        </div>
      </div>
    </SettingsSection>
  </SettingsCard>
</template>

<style scoped>
.block {
  height: 80px;
  border-radius: var(--radius-sm);
}

.key {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.key.missing {
  padding: var(--s3) var(--s4) var(--s4);
  border: 1px solid var(--amber-line);
  border-radius: var(--radius-sm);
  background: var(--amber-soft);
}

.nudge {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--amber);
  font-size: var(--text-sm);
  font-weight: 600;
}

.nudge svg {
  width: 14px;
  height: 14px;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
}

.row > :first-child {
  flex: 1;
}

.console {
  color: var(--accent);
  font-size: var(--text-xs);
}
</style>
