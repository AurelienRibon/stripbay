<script setup lang="ts">
import { GitBranch } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { copyText } from '../composables/clipboard';
import { vTooltip } from '../composables/tooltip';

// The branch of an agent's session, on one line: a long one ends in an ellipsis, the tooltip names it whole, a
// click copies it.
const props = defineProps<{ branch: string }>();

const copied = ref(false);
const hint = computed(() => (copied.value ? 'Copied' : `${props.branch}\nClick to copy`));
let timer: ReturnType<typeof setTimeout> | undefined;

async function copy(): Promise<void> {
  if (!(await copyText(props.branch))) return;
  copied.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => (copied.value = false), 1400);
}
</script>

<template>
  <button type="button" class="branch mono" v-tooltip="hint" @click="copy">
    <GitBranch />
    <span class="truncate">{{ branch }}</span>
  </button>
</template>

<style scoped>
.branch {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.branch:hover {
  color: var(--ink);
}

.branch svg {
  flex: none;
  width: 12px;
  height: 12px;
  color: var(--ink-4);
}
</style>
