<script setup lang="ts">
import { onMounted, onScopeDispose, ref } from 'vue';

// A text cut to its first lines, with a button to read the rest. The button only shows when the text overflows.
defineProps<{ text: string }>();

const box = ref<HTMLElement>();
const expanded = ref(false);
const overflows = ref(false);

// Measured while clamped only: once expanded, the button stays to fold it back.
function measure(): void {
  const el = box.value;
  if (el && !expanded.value) overflows.value = el.scrollHeight > el.clientHeight + 1;
}

const observer = new ResizeObserver(measure);
onMounted(() => box.value && observer.observe(box.value));
onScopeDispose(() => observer.disconnect());
</script>

<template>
  <span class="clamped-note">
    <span ref="box" :class="['body', { clamped: !expanded }]">{{ text }}</span>
    <button v-if="overflows" type="button" class="toggle" :aria-expanded="expanded" @click="expanded = !expanded">
      {{ expanded ? 'Show less' : 'Show more' }}
    </button>
  </span>
</template>

<style scoped>
.clamped-note {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}

.body.clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
  line-clamp: 5;
  overflow: hidden;
}

.toggle {
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink-2);
  font: inherit;
  font-style: normal;
  font-weight: 500;
  cursor: pointer;
}

.toggle:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
