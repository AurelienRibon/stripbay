<script setup lang="ts">
import type { Shortcut } from '../composables/keyTip';
import TipKey from './TipKey.vue';

// A tooltip that tells what keys do: what the control is about, when it says something, then one line per shortcut,
// its keys first and what they do after, the actions lined up.
defineProps<{ shortcuts: Shortcut[]; about?: string }>();
</script>

<template>
  <span class="key-tip">
    <span v-if="about" class="about">{{ about }}</span>
    <span v-if="shortcuts.length" :class="['shortcuts', { below: about }]">
      <template v-for="{ keys, action } in shortcuts" :key="action">
        <span class="keys">
          <template v-for="(key, index) in keys" :key="index">
            <span v-if="index" class="plus">+</span>
            <TipKey :k="key" />
          </template>
        </span>
        <span>{{ action }}</span>
      </template>
    </span>
  </span>
</template>

<style scoped>
.key-tip,
.about {
  display: block;
}

.shortcuts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 8px;
  align-items: center;
}

.below {
  margin-top: 4px;
  padding-top: 5px;
  border-top: 1px solid color-mix(in srgb, var(--canvas) 18%, transparent);
}

/* Right-aligned: the main key of Tab and Shift + Tab stands in the same place. */
.keys {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  white-space: nowrap;
}

.plus {
  margin: 0 4px;
}
</style>
