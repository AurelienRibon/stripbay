<script setup lang="ts">
import { ref } from 'vue';
import type { Artifact } from '../../../src/core/types';
import FinderIcon from '../components/FinderIcon.vue';
import { attempt } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import { revealArtifact } from '../lib/api';

// Shows the file of an artifact in the Finder, selected in its folder: from there it goes to a colleague, by mail or
// a drop in a chat. Labelled, it says so in words; otherwise its tooltip does.
const props = defineProps<{ artifact: Artifact; labelled?: boolean }>();

const LABEL = 'Show in Finder';
const busy = ref(false);

async function reveal(): Promise<void> {
  busy.value = true;
  await attempt(() => revealArtifact(props.artifact.id));
  busy.value = false;
}
</script>

<template>
  <button type="button" :aria-label="LABEL" :disabled="busy" v-tooltip="labelled ? undefined : LABEL" @click="reveal">
    <FinderIcon />
    <span v-if="labelled">{{ LABEL }}</span>
  </button>
</template>
