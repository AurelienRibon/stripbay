<script setup lang="ts">
import { WandSparkles } from 'lucide-vue-next';
import SettingsCard from './SettingsCard.vue';
import SettingsSection from './SettingsSection.vue';

// The rewrite of new tickets, with their type and priority. Nothing to set: it runs on the owner's Claude login, as
// his agents do, so the card only says so.
</script>

<template>
  <SettingsCard title="Ticket rewrite">
    <template #icon><WandSparkles /></template>
    <template #intro>Sonnet turns what you typed into a ticket.</template>

    <SettingsSection title="On your Claude login">
      <template #description>
        Like your agents, no API key. Haiku names their branches and Sonnet explains the calls auto mode refuses them,
        the same way.
      </template>
    </SettingsSection>
  </SettingsCard>
</template>
