<script setup lang="ts">
import CopyButton from '../components/CopyButton.vue';

// A line to paste somewhere else (a terminal, a Claude Code session), whole, with its copy button.
defineProps<{ text: string; hint: string }>();
</script>

<template>
  <div class="command">
    <code>{{ text }}</code>
    <CopyButton :text="text" :hint="hint" />
  </div>
</template>

<style scoped>
.command {
  display: flex;
  align-items: center;
  gap: var(--s2);
  min-width: 0;
  padding: 4px 4px 4px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
}

code {
  flex: 1;
  min-width: 0;
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}
</style>
