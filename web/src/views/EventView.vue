<script setup lang="ts">
import { computed } from 'vue';
import { eventRef } from '../../../src/core/event-refs';
import StateMessage from '../components/StateMessage.vue';
import { usePageTitle } from '../composables/title';

// Where /e/<event id> ends when the event has no ticket to open: found, the router goes straight to its ticket.
const props = defineProps<{ eventId: string }>();

const name = computed(() => eventRef(Number(props.eventId)));
usePageTitle(() => name.value);
</script>

<template>
  <div class="page">
    <StateMessage :title="`${name} not found`">
      It was deleted with its ticket, never existed, or belongs to a hidden app.
      <RouterLink to="/" class="btn btn-sm">Go to the overview</RouterLink>
    </StateMessage>
  </div>
</template>

<style scoped>
.page {
  max-width: 640px;
  padding: var(--s10);
}

.btn {
  display: flex;
  width: fit-content;
}
</style>
