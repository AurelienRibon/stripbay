<script setup lang="ts">
import { ref, watch } from 'vue';

// How many agents work in an app, inside its dot. A rise drops the new number in from above and pushes the old
// one out below, a fall lifts them both the other way: the eye tells which at once. The first agent drops in
// alone, and the last one drops out with nothing behind it.
const props = defineProps<{ value: number }>();

const flow = ref<'drop' | 'lift'>('drop');
watch(
  () => props.value,
  (next, previous) => (flow.value = next > previous || next === 0 ? 'drop' : 'lift'),
);
</script>

<template>
  <span class="working-count num">
    <Transition :name="flow">
      <span v-if="value" :key="value">{{ value }}</span>
    </Transition>
  </span>
</template>

<style scoped>
.working-count {
  display: grid;
  place-items: center;
}

.working-count > span {
  grid-area: 1 / 1;
}

/* Both numbers move as one strip, the old one pushed out by the new one, which lands with a small bounce. */
.drop-enter-active,
.lift-enter-active,
.drop-leave-active,
.lift-leave-active {
  transition:
    transform 320ms linear(0, 0.45 12%, 0.8 25%, 1 35%, 1.12 45%, 1.04 60%, 0.98 75%, 1),
    opacity 120ms linear;
}

.drop-enter-from,
.lift-leave-to {
  transform: translateY(-11px);
  opacity: 0;
}

.drop-leave-to,
.lift-enter-from {
  transform: translateY(11px);
  opacity: 0;
}
</style>
