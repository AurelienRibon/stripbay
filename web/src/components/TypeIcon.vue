<script setup lang="ts">
import type { TicketType } from '../../../src/core/types';
import { TYPE_META } from '../lib/meta';

defineProps<{ type: TicketType }>();
</script>

<template>
  <component
    :is="TYPE_META[type].icon"
    :class="['type-icon', `tone-${TYPE_META[type].tone}`]"
    :aria-label="TYPE_META[type].label"
    role="img"
  />
</template>

<style scoped>
.type-icon {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--tone);
}
</style>
