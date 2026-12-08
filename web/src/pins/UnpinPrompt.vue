<script setup lang="ts">
import { computed, ref } from 'vue';
import { removePin, unpinAsked } from './pinning';
import UnpinDialog from './UnpinDialog.vue';

// Confirms the unpin asked from the tooltip of an artifact (askUnpin), in a ticket or on the overview.
const asked = computed(() => unpinAsked.value);
const busy = ref(false);

async function confirm(): Promise<void> {
  const pin = asked.value;
  if (!pin) return;
  busy.value = true;
  const removed = await removePin(pin.pinId);
  busy.value = false;
  if (removed) cancel();
}

function cancel(): void {
  unpinAsked.value = null;
}
</script>

<template>
  <UnpinDialog
    :open="asked !== null"
    :title="asked?.title ?? ''"
    :app-name="asked?.appName ?? ''"
    :original="asked?.original ?? null"
    :busy="busy"
    @confirm="confirm"
    @cancel="cancel"
  />
</template>
