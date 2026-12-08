<script setup lang="ts">
import { TriangleAlert, WandSparkles } from 'lucide-vue-next';
import { computed } from 'vue';
import StateMessage from '../components/StateMessage.vue';
import { anthropic, anthropicKeyMissing, saveAnthropic } from '../composables/anthropic';
import ApiKeyField from './ApiKeyField.vue';
import SettingsCard from './SettingsCard.vue';
import SettingsSection from './SettingsSection.vue';

// The rewrite of new tickets, with their type and priority, on the owner's Anthropic key. Without a key the field
// stands out, as the link to Settings does in the sidebar.
const settings = computed(() => anthropic.data.value);
const on = computed(() => Boolean(settings.value?.anthropicKeyHint));

function saveKey(apiKey: string | null): Promise<boolean> {
  return saveAnthropic({ anthropicApiKey: apiKey });
}
</script>

<template>
  <SettingsCard title="Ticket rewrite" :state="{ label: on ? 'On' : 'Off', on }">
    <template #icon><WandSparkles /></template>
    <template #intro>Sonnet turns what you typed into a ticket, with its type and priority.</template>

    <StateMessage v-if="anthropic.error.value && !settings" title="Could not load the settings" tone="error">
      {{ anthropic.error.value }}
    </StateMessage>
    <div v-else-if="!settings" class="skeleton block" />

    <SettingsSection v-else title="Anthropic API key">
      <template #description>
        Haiku names branches with it too, and Sonnet explains the calls auto mode refuses your agents. It stays in
        Stripbay's <code>.env</code>, out of the browser.
      </template>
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
