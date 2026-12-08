<script setup lang="ts">
import { LoaderCircle, Mic, Square } from 'lucide-vue-next';
import { computed } from 'vue';
import type { Dictation } from '../composables/dictation';
import { KEYS, keyTip } from '../composables/keyTip';
import { vTooltip } from '../composables/tooltip';
import { voiceReady } from '../composables/voice';

// The microphone of a text field, there once the chosen model has its key in Settings: press to speak, press again to
// have it written down at the caret. While it records, it turns red, counts the time and shows that Enter stops it
// and Escape drops it.
const props = defineProps<{ dictation: Dictation }>();

const LABELS = {
  idle: 'Dictate',
  recording: 'Stop and write it down (Enter), or drop it (Esc)',
  transcribing: 'Writing it down',
};
const RECORDING_TIP = keyTip([
  { keys: [KEYS.enter], action: 'Stop and write it down' },
  { keys: [KEYS.esc], action: 'Drop the recording' },
]);

const state = computed(() => props.dictation.state.value);
const clock = computed(() => {
  const seconds = props.dictation.seconds.value;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
});
</script>

<template>
  <button
    v-if="voiceReady || state !== 'idle'"
    type="button"
    :class="['btn btn-sm dictate', state, { 'btn-icon': state !== 'recording' }]"
    v-tooltip="state === 'recording' ? RECORDING_TIP : LABELS[state]"
    :aria-label="LABELS[state]"
    :aria-busy="state === 'transcribing'"
    @click="dictation.toggle()"
  >
    <Square v-if="state === 'recording'" class="stop" />
    <LoaderCircle v-else-if="state === 'transcribing'" class="spin" />
    <Mic v-else />
    <template v-if="state === 'recording'">
      <span class="clock num">{{ clock }}</span>
      <kbd class="key">↵</kbd>
      <kbd class="key">esc</kbd>
    </template>
  </button>
</template>

<style scoped>
.dictate.recording {
  color: var(--red);
  background: var(--red-soft);
  animation: breathe 1.6s ease-in-out infinite;
}

.dictate.recording:hover {
  background: color-mix(in srgb, var(--red) 16%, var(--surface));
}

.stop {
  fill: currentColor;
}

.dictate .stop {
  width: 10px;
  height: 10px;
}

.clock {
  font-size: var(--text-xs);
  font-weight: 600;
}

.key {
  border-color: color-mix(in srgb, var(--red) 35%, transparent);
  background: transparent;
  color: inherit;
}

.dictate.transcribing {
  color: var(--accent);
  cursor: progress;
}

.spin {
  animation: spin 900ms linear infinite;
}

@keyframes breathe {
  50% {
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--red) 18%, transparent);
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
