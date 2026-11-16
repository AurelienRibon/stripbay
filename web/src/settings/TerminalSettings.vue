<script setup lang="ts">
import { SquareTerminal } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { TERMINAL_APP_NAMES, type TerminalApp } from '../../../src/core/types';
import StateMessage from '../components/StateMessage.vue';
import { saveTerminal, terminal } from '../composables/terminal';
import ChoiceCards from './ChoiceCards.vue';
import SettingsCard from './SettingsCard.vue';
import SettingsSection from './SettingsSection.vue';

// The terminal an agent's session opens in, among those of this machine Docket can open. A choice saves at once.
const PITCHES: Record<TerminalApp, string> = {
  ghostty: 'A new tab in its front window',
  terminal: 'A new window',
};

const settings = computed(() => terminal.data.value);
const choices = computed(() =>
  (settings.value?.installed ?? []).map((app) => ({ value: app, name: TERMINAL_APP_NAMES[app], pitch: PITCHES[app] })),
);
const button = computed(() => `Open in ${settings.value?.chosen ? TERMINAL_APP_NAMES[settings.value.chosen] : '…'}`);
const saving = ref(false);

async function choose(chosen: TerminalApp): Promise<void> {
  saving.value = true;
  await saveTerminal({ chosen });
  saving.value = false;
}
</script>

<template>
  <SettingsCard title="Terminal">
    <template #icon><SquareTerminal /></template>
    <template #intro>
      Talk to an agent in a terminal, in one click. On each agent of a ticket, <strong>{{ button }}</strong> resumes its
      session there, in its folder: the resume command, without the copy and paste.
    </template>

    <StateMessage v-if="terminal.error.value && !settings" title="Could not load the settings" tone="error">
      {{ terminal.error.value }}
    </StateMessage>
    <div v-else-if="!settings" class="skeleton block" />
    <StateMessage v-else-if="!choices.length" title="No terminal to open">
      Docket opens Ghostty and Terminal, on a Mac: this machine has neither.
    </StateMessage>

    <SettingsSection v-else title="Opens in">
      <template #description>
        Those of this Mac Docket can open. Terminal gets a window: it lets no script open a tab.
      </template>
      <ChoiceCards :choices="choices" :chosen="settings.chosen" label="Terminal" :saving="saving" @choose="choose" />
    </SettingsSection>
  </SettingsCard>
</template>

<style scoped>
.block {
  height: 80px;
  border-radius: var(--radius-sm);
}
</style>
