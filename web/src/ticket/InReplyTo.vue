<script setup lang="ts">
import type { TicketEvent } from '../../../src/core/types';
import QuotedEvent from './QuotedEvent.vue';

// What a summary or a question answers, quoted above it (inReplyTo), oldest first.
defineProps<{ events: TicketEvent[] }>();
</script>

<template>
  <ul class="in-reply-to" aria-label="In reply to">
    <QuotedEvent v-for="event in events" :key="event.id" :event="event" />
  </ul>
</template>

<style scoped>
.in-reply-to {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 2px 0;
  padding: 8px 12px 9px;
  border-left: 2px solid color-mix(in srgb, var(--tone) 45%, transparent);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: color-mix(in srgb, var(--surface) 65%, transparent);
  list-style: none;
}
</style>
