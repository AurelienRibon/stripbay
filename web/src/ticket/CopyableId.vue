<script setup lang="ts">
import { ref } from 'vue';
import AppTooltip from '../components/AppTooltip.vue';
import { copyText } from '../composables/clipboard';

// The ticket id in the header: a click copies it whole, where a double-click selects half of it, at the hyphen.
const props = defineProps<{ id: string }>();

const copied = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

async function copy(): Promise<void> {
  if (!(await copyText(props.id))) return;
  copied.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => (copied.value = false), 1400);
}
</script>

<template>
  <AppTooltip :text="copied ? 'Copied' : `Copy ${id}`" side="bottom">
    <button type="button" class="num id" @click="copy">{{ id }}</button>
  </AppTooltip>
</template>

<style scoped>
.id {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.id:hover {
  color: var(--ink);
}
</style>
