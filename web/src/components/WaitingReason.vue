<script setup lang="ts">
import { Hourglass } from 'lucide-vue-next';
import { vTooltip } from '../composables/tooltip';

// What a ticket set aside waits for, on the line below its title, a corner from the title leading to it as to a
// reply. A click edits it.
defineProps<{ reason: string }>();
const emit = defineEmits<{ edit: [] }>();
</script>

<template>
  <button type="button" class="reason" v-tooltip="'Change what it waits for'" @click="emit('edit')">
    <Hourglass />
    <span v-if="reason" class="text">{{ reason }}</span>
    <span v-else class="text none">No reason given</span>
  </button>
</template>

<style scoped>
.reason {
  position: relative;
  z-index: 1; /* above the stretched link of the row */
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  min-width: 0;
  margin-top: -4px;
  padding: 0 0 0 20px;
  border: 0;
  background: none;
  color: var(--ink-2);
  font-size: var(--text-sm);
  cursor: pointer;
}

.reason:hover {
  color: var(--ink);
}

/* The corner, from under the start of the title to the middle of the hourglass and the text: its stroke, 1.5px
   thick, centered on the line. */
.reason::before {
  content: '';
  position: absolute;
  top: -7px;
  bottom: calc(50% - 0.75px);
  left: 5px;
  width: 9px;
  border-bottom: 1.5px solid var(--ink-4);
  border-left: 1.5px solid var(--ink-4);
  border-bottom-left-radius: 6px;
}

.reason svg {
  flex: none;
  width: 13px;
  height: 13px;
  color: var(--teal);
}

.text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.none {
  color: var(--ink-4);
  font-style: italic;
}
</style>
