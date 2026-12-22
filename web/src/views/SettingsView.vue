<script setup lang="ts">
import { computed } from 'vue';
import { useMediaQuery } from '../composables/mediaQuery';
import { usePageTitle } from '../composables/title';
import AboutSettings from '../settings/AboutSettings.vue';
import AgentSettings from '../settings/AgentSettings.vue';
import HelperSettings from '../settings/HelperSettings.vue';
import MachineSettings from '../settings/MachineSettings.vue';
import TerminalSettings from '../settings/TerminalSettings.vue';
import VoiceSettings from '../settings/VoiceSettings.vue';

// How Stripbay works for its owner, one box per subject: which Stripbay runs and what this Mac gives it on the left (the
// checks right under it, where the sidebar sends a problem), how the owner and the agents work on the right. The two columns are about as tall.
// On a narrow screen the right column goes under the left one, on a large one the boxes take three or four columns.
usePageTitle(() => 'Settings');

const large = useMediaQuery('(min-width: 2560px)');
const largest = useMediaQuery('(min-width: 3200px)');
const columns = computed(() => {
  if (largest.value) {
    return [[AboutSettings, TerminalSettings], [MachineSettings], [AgentSettings, HelperSettings], [VoiceSettings]];
  }
  if (large.value) {
    return [
      [AboutSettings, MachineSettings],
      [TerminalSettings, AgentSettings],
      [HelperSettings, VoiceSettings],
    ];
  }
  return [
    [AboutSettings, MachineSettings, TerminalSettings],
    [AgentSettings, HelperSettings, VoiceSettings],
  ];
});
</script>

<template>
  <div class="page">
    <h1 class="heading">Settings</h1>
    <div class="columns">
      <div v-for="(boxes, index) in columns" :key="index" class="column">
        <component :is="box" v-for="(box, row) in boxes" :key="row" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  max-width: 1320px;
  padding: var(--page-top) var(--s10) var(--s12);
}

.heading {
  font-size: var(--text-2xl);
  font-weight: var(--title-weight);
  line-height: var(--head-height);
  letter-spacing: var(--title-tracking);
}

.columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 520px), 1fr));
  align-items: start;
  gap: var(--s4);
}

.column {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}

@media (min-width: 2560px) {
  .page {
    max-width: none;
  }
}
</style>
