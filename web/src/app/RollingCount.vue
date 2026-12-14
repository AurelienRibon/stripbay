<script setup lang="ts">
import { ref, watch } from 'vue';

// A count that rolls: the old number leaves upward and the new one comes from below, the other way round
// when it drops. Zero shows nothing, unless `zero` asks for it.
const props = defineProps<{ value: number; zero?: boolean }>();

const rising = ref(true);
watch(
  () => props.value,
  (next, previous) => (rising.value = next >= previous),
);
</script>

<template>
  <span class="rolling num">
    <Transition :name="rising ? 'rise' : 'fall'">
      <span :key="value">{{ value || zero ? value : '' }}</span>
    </Transition>
  </span>
</template>

<style scoped>
.rolling {
  display: inline-grid;
  min-width: 1ch;
}

.rolling > span {
  grid-area: 1 / 1;
}

.rise-enter-active,
.fall-enter-active {
  transition:
    transform 300ms var(--ease-out),
    opacity 300ms var(--ease-out);
}

.rise-leave-active,
.fall-leave-active {
  transition:
    transform 180ms ease-in,
    opacity 180ms ease-in;
}

.rise-enter-from,
.fall-leave-to {
  transform: translateY(8px);
  opacity: 0;
}

.rise-leave-to,
.fall-enter-from {
  transform: translateY(-8px);
  opacity: 0;
}
</style>
