<script setup lang="ts">
import { Pin } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import type { Artifact } from '../../../src/core/types';
import { appOfTicketId } from '../composables/apps';
import { KEYS, keyTip } from '../composables/keyTip';
import { vTooltip } from '../composables/tooltip';
import { pinToApp, removePin } from './pinning';
import UnpinDialog from './UnpinDialog.vue';

// Pins an artifact of a ticket to the page of its app, or unpins it after a confirmation. Labelled, it says so in
// words; otherwise its tooltip does.
defineOptions({ inheritAttrs: false });
const props = defineProps<{ artifact: Artifact; labelled?: boolean }>();

const appName = computed(() => appOfTicketId(props.artifact.ticketId)?.name ?? 'its app');
// What the server answered, until the ticket reloads with it: the button does not flicker back meanwhile.
const answered = ref<{ pinId: number | null } | null>(null);
watch(
  () => props.artifact.pinId,
  () => (answered.value = null),
);
const pinId = computed(() => (answered.value ? answered.value.pinId : props.artifact.pinId));
const pinned = computed(() => pinId.value !== null);
const label = computed(() => (pinned.value ? `Pinned to ${appName.value}` : `Pin to ${appName.value}`));
const tip = computed(() => {
  if (props.labelled) return undefined;
  return pinned.value ? keyTip([{ keys: [KEYS.click], action: 'Unpin' }], `${label.value}.`) : label.value;
});

const busy = ref(false);
const confirming = ref(false);
const dropped = ref(false); // replays the drop of the pin, once pinned by this button

async function toggle(): Promise<void> {
  if (pinned.value) {
    confirming.value = true;
    return;
  }
  busy.value = true;
  const pin = await pinToApp(props.artifact, appName.value);
  busy.value = false;
  if (!pin) return;
  answered.value = { pinId: pin.id };
  dropped.value = true;
}

async function confirmUnpin(): Promise<void> {
  if (pinId.value === null) return;
  busy.value = true;
  const removed = await removePin(pinId.value);
  busy.value = false;
  if (!removed) return;
  answered.value = { pinId: null };
  dropped.value = false;
  confirming.value = false;
}
</script>

<template>
  <button
    type="button"
    v-bind="$attrs"
    :class="['pin-toggle', { pinned, dropped, labelled }]"
    :aria-pressed="pinned"
    :aria-label="label"
    :disabled="busy"
    v-tooltip="tip"
    @click.stop="toggle"
  >
    <Pin />
    <span v-if="labelled">{{ pinned ? 'Pinned' : label }}</span>
  </button>
  <UnpinDialog
    :open="confirming"
    :title="artifact.caption || artifact.name"
    :app-name="appName"
    :original="artifact.ticketId"
    :busy="busy"
    @confirm="confirmUnpin"
    @cancel="confirming = false"
  />
</template>

<style scoped>
.pin-toggle svg {
  transition:
    color 150ms var(--ease-out),
    fill 150ms var(--ease-out);
}

.pinned,
.pinned:hover {
  color: var(--accent);
}

.pinned svg {
  fill: currentColor;
}

.dropped svg {
  animation: drop 260ms var(--ease-out);
}

@keyframes drop {
  from {
    opacity: 0.3;
    transform: translateY(-5px) rotate(-30deg) scale(1.15);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dropped svg {
    animation: none;
  }
}
</style>
