<script setup lang="ts">
import { usePageTitle } from '../composables/title';
import AgentSettings from '../settings/AgentSettings.vue';
import RewriteSettings from '../settings/RewriteSettings.vue';
import TerminalSettings from '../settings/TerminalSettings.vue';
import VoiceSettings from '../settings/VoiceSettings.vue';

// How Docket works for its owner, one box per subject.
usePageTitle(() => 'Settings');
</script>

<template>
  <div class="page">
    <h1 class="heading">Settings</h1>
    <TerminalSettings />
    <RewriteSettings />
    <VoiceSettings />
    <AgentSettings />
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  max-width: 800px;
  padding: var(--s8) var(--s10) var(--s12);
}

.heading {
  font-size: var(--text-2xl);
  letter-spacing: -0.01em;
}
</style>
