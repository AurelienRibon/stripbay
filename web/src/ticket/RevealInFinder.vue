<script setup lang="ts">
import { ref } from 'vue';
import FinderIcon from '../components/FinderIcon.vue';
import { attempt } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import { revealArtifact, revealPin } from '../lib/api';

// Shows a file in the Finder, selected in its folder: from there it goes to a colleague, by mail or a drop in a chat.
// The file is the one of an artifact of a ticket, or the copy of a pin. Labelled, the button says so in words;
// otherwise its tooltip does.
const props = defineProps<{ file: { artifact: number } | { pin: number }; labelled?: boolean }>();

const LABEL = 'Show in Finder';
const busy = ref(false);

async function reveal(): Promise<void> {
  busy.value = true;
  const { file } = props;
  await attempt(() => ('pin' in file ? revealPin(file.pin) : revealArtifact(file.artifact)));
  busy.value = false;
}
</script>

<template>
  <button type="button" :aria-label="LABEL" :disabled="busy" v-tooltip="labelled ? undefined : LABEL" @click="reveal">
    <FinderIcon />
    <span v-if="labelled">{{ LABEL }}</span>
  </button>
</template>
