<script setup lang="ts">
import { RotateCw } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { ApiError, TicketSession } from '../../../src/core/types';
import WhyDisabled from '../components/WhyDisabled.vue';
import { requestRefresh } from '../composables/live';
import { attempt, showTicketToast } from '../composables/toast';
import { addEntry, type NewEntry } from '../lib/api';

// Tells a listening session stopped on an API error to try again, in one click: a comment on the ticket, which
// its claim passes on within seconds and which opens a new turn. Unlike a resume, its process goes on as it is.
// Once per error: a retry that fails shows a new one.
const props = defineProps<{ session: TicketSession; apiError: ApiError; blocked: string | null }>();

const RETRY: NewEntry = { kind: 'comment', title: 'Retry', body: 'Your last turn stopped on an API error.' };

const sending = ref(false);
const toldAt = ref<string | null>(null);
const reason = computed(
  () => props.blocked ?? (toldAt.value === props.apiError.at ? 'Told already: it tries again in a moment.' : null),
);

async function retry(): Promise<void> {
  sending.value = true;
  const told = await attempt(() => addEntry(props.session.ticketId, RETRY));
  sending.value = false;
  if (!told) return;
  toldAt.value = props.apiError.at;
  showTicketToast(props.session.ticketId, 'agent told to retry');
  requestRefresh();
}
</script>

<template>
  <WhyDisabled
    hint="Comments “Retry” on the ticket: its claim passes it on, and it tries its last turn again. Nothing is restarted."
    :reason="reason"
  >
    <button type="button" class="btn btn-agent btn-sm" :disabled="reason !== null || sending" @click="retry">
      <RotateCw />
      {{ sending ? 'Telling it…' : 'Tell it to retry' }}
    </button>
  </WhyDisabled>
</template>
