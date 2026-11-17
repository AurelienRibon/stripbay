<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next';
import type { ConversationTool } from '../../../src/core/types';
import { vTooltip } from '../composables/tooltip';

// A tool the agent called: one line, unfolding on the start of its input and output. `running` while the
// session waits for its result.
defineProps<{ tool: ConversationTool; running: boolean }>();
</script>

<template>
  <details :class="['tool', { error: tool.error }]">
    <summary>
      <ChevronRight class="chevron" />
      <span class="name mono">{{ tool.name }}</span>
      <span class="summary truncate" v-tooltip="tool.summary">{{ tool.summary }}</span>
      <span v-if="running" class="running">running</span>
    </summary>
    <pre class="mono">{{ tool.input }}</pre>
    <pre v-if="tool.output !== null" class="mono output">{{ tool.output }}</pre>
  </details>
</template>

<style scoped>
.tool {
  margin-left: 22px;
  font-size: var(--text-sm);
}

/* Baseline-aligned, so the row lines up on its text with what sits beside it (the time in the conversation) */
summary {
  display: flex;
  align-items: baseline;
  gap: 6px;
  line-height: 24px;
  padding: 0 6px 0 2px;
  border-radius: var(--radius-sm);
  color: var(--ink-3);
  cursor: pointer;
  list-style: none;
}

summary::-webkit-details-marker {
  display: none;
}

summary:hover {
  background: var(--surface-2);
}

.chevron {
  flex: none;
  align-self: center;
  width: 13px;
  height: 13px;
  color: var(--ink-4);
  transition: transform 120ms var(--ease-out);
}

.tool[open] .chevron {
  transform: rotate(90deg);
}

.name {
  flex: none;
  color: var(--ink-2);
  font-weight: 500;
}

.error .name {
  color: var(--red);
}

.summary {
  flex: 1;
}

.running {
  flex: none;
  color: var(--green);
  font-size: var(--text-xs);
  font-weight: 500;
  animation: breathe 1.6s ease-in-out infinite;
}

@keyframes breathe {
  50% {
    opacity: 0.4;
  }
}

pre {
  max-height: 280px;
  margin: 4px 0 6px 21px;
  padding: var(--s2) var(--s3);
  overflow: auto;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: 11.5px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.output {
  border-left: 2px solid var(--line-strong);
}

.error .output {
  border-left-color: var(--red);
  background: var(--red-soft);
}
</style>
