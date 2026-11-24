<script setup lang="ts">
import {
  Bell,
  Bot,
  CirclePause,
  Ear,
  FileText,
  Globe,
  Lightbulb,
  Pencil,
  Search,
  SquareTerminal,
  TriangleAlert,
  Wrench,
} from 'lucide-vue-next';
import type { Component } from 'vue';
import { vTooltip } from '../composables/tooltip';
import type { TickerIcon, TickerLine } from '../lib/ticker';

// The lines of the agent ticker: the step it runs now, under the ones before it fading out. The places that show
// them size them with --ticker-text and --ticker-past-text.
defineProps<{ lines: TickerLine[] }>();

const ICONS: Record<TickerIcon, Component> = {
  command: SquareTerminal,
  read: FileText,
  edit: Pencil,
  search: Search,
  web: Globe,
  agent: Bot,
  thought: Lightbulb,
  tool: Wrench,
  waiting: Bell,
  stalled: TriangleAlert,
  listening: Ear,
  idle: CirclePause,
};
</script>

<template>
  <TransitionGroup tag="ol" name="tick" class="lines" aria-label="What the agent does now">
    <li
      v-for="(line, index) in lines"
      :key="line.id"
      :class="['line', line.tone ?? 'past', `icon-${line.icon}`, { failed: line.failed }]"
      :style="{ '--age': lines.length - 1 - index }"
    >
      <span v-if="line.tone === 'working' || line.tone === 'background'" class="spinner" />
      <component :is="ICONS[line.icon]" v-else class="icon" />
      <span class="label truncate" v-tooltip="line.label">{{ line.label }}</span>
      <span class="time">{{ line.time }}</span>
    </li>
  </TransitionGroup>
</template>

<style scoped>
.lines {
  position: relative;
  margin: 0;
  padding: 0;
  list-style: none;
}

.line {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 22px;
  font-size: var(--ticker-text, var(--text-md));
  transition:
    opacity 400ms var(--ease-out),
    color 400ms var(--ease-out);
}

.label {
  font-weight: 600;
}

.time {
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.icon {
  flex: none;
  width: 14px;
  height: 14px;
}

/* The steps before, older ones fainter: the last of them at full strength. */
.past {
  min-height: 20px;
  color: var(--ink-3);
  font-size: var(--ticker-past-text, var(--text-sm));
  opacity: calc(1 - (var(--age) - 1) * 0.2);
}

.past .label {
  font-weight: 400;
}

.past .icon {
  width: 12px;
  height: 12px;
}

.past .time {
  color: var(--ink-4);
}

.past.failed {
  color: var(--red);
}

.waiting {
  color: var(--amber);
}

.stalled {
  color: var(--red);
}

.idle .label,
.background .label {
  color: var(--ink-2);
  font-weight: 500;
}

.idle .icon {
  color: var(--ink-4);
}

.idle.icon-listening .icon {
  color: var(--green);
}

.spinner {
  flex: none;
  width: 12px;
  height: 12px;
  margin: 0 1px;
  border: 1.6px solid color-mix(in srgb, var(--claude) 25%, transparent);
  border-top-color: var(--claude);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

/* A command the agent left running: turning, slower and quieter than the agent at work. */
.background .spinner {
  border-color: color-mix(in srgb, var(--ink-3) 25%, transparent);
  border-top-color: var(--ink-3);
  animation-duration: 1.6s;
}

.tick-enter-from {
  opacity: 0;
  transform: translateY(8px);
}

.tick-leave-to {
  opacity: 0;
}

.tick-enter-active,
.tick-leave-active,
.tick-move {
  transition:
    opacity 400ms var(--ease-out),
    transform 400ms var(--ease-out);
}

/* The oldest line fades where it is while the others move up. */
.tick-leave-active {
  position: absolute;
  inset: 0 0 auto;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
