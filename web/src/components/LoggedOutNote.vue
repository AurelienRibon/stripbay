<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next';
import { LOGGED_OUT, loggedOut } from '../composables/claudeLogin';
import { foldAway, unfold } from '../ticket/fold';

// Above the buttons of a field while Claude Code is logged out: why they are greyed. What the owner typed stays there.
</script>

<template>
  <Transition :css="false" appear @enter="unfold" @leave="foldAway">
    <p v-if="loggedOut" class="note"><TriangleAlert />{{ LOGGED_OUT }}</p>
  </Transition>
</template>

<style scoped>
.note {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  color: var(--red);
  font-size: var(--text-xs);
  font-weight: 500;
}

.note svg {
  flex: none;
  width: 13px;
  height: 13px;
}
</style>
