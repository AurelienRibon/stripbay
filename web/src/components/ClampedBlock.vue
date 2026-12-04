<script setup lang="ts">
import { ref } from 'vue';
import { useOverflow } from '../composables/overflow';

// Rich content cut to its first `lines`, with a button to read the rest, at the right end like the actions of the
// rows it sits in. The button only shows when it overflows.
defineProps<{ lines: number }>();

const box = ref<HTMLElement>();
const expanded = ref(false);
const overflows = useOverflow(box, expanded);
</script>

<template>
  <div class="clamped-block">
    <div ref="box" :class="['content', { clamped: !expanded }]" :style="{ '--lines': lines }"><slot /></div>
    <button v-if="overflows" type="button" class="toggle" :aria-expanded="expanded" @click="expanded = !expanded">
      {{ expanded ? 'Show less' : 'Show more' }}
    </button>
  </div>
</template>

<style scoped>
.content.clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--lines);
  line-clamp: var(--lines);
  overflow: hidden;
}

.toggle {
  display: block;
  margin: 2px 0 0 auto;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink-2);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}

.toggle:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
