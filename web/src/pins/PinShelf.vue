<script setup lang="ts">
import { ArrowUpRight, Pin as PinIcon, PinOff } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { App, Pin } from '../../../src/core/types';
import { useOverlay } from '../composables/overlay';
import { holdPage } from '../composables/pageReady';
import { useResource } from '../composables/resource';
import { fetchPins } from '../lib/api';
import { isMedia, type ViewerItem } from '../ticket/media';
import MediaViewer from '../ticket/MediaViewer.vue';
import ReportViewer from '../ticket/ReportViewer.vue';
import PinCard from './PinCard.vue';
import { removePin } from './pinning';
import UnpinDialog from './UnpinDialog.vue';

// The artifacts kept on the page of the app, the latest first: hidden while there are none. They open as in a
// ticket, in overlays the address holds (?report=<pin id>, ?media=<pin id>).
const props = defineProps<{ app: App }>();

const pins = useResource(
  () => fetchPins(props.app.key),
  () => props.app.key,
  shownPins,
);
holdPage(() => !pins.loading.value);
const list = computed(() => pins.data.value ?? []);

const mediaOverlay = useOverlay('media');
const reportOverlay = useOverlay('report');
const media = computed(() => list.value.filter(isMedia).map(viewerItem));
const report = computed(
  () => list.value.find((pin) => pin.kind === 'html' && String(pin.id) === reportOverlay.value.value) ?? null,
);

const unpinning = ref<Pin | null>(null);
const busy = ref(false);

function open(pin: Pin): void {
  if (isMedia(pin)) mediaOverlay.open(String(pin.id));
  else if (pin.kind === 'html') reportOverlay.open(String(pin.id));
  else window.open(pin.url, '_blank', 'noopener');
}

async function confirmUnpin(): Promise<void> {
  const pin = unpinning.value;
  if (!pin) return;
  busy.value = true;
  const removed = await removePin(pin.id);
  busy.value = false;
  if (!removed) return;
  unpinning.value = null;
  if (reportOverlay.value.value === String(pin.id)) reportOverlay.close();
  if (mediaOverlay.value.value === String(pin.id)) mediaOverlay.close();
}
</script>

<script lang="ts">
// The pins each app showed last: its shelf comes back whole, then reloads in place.
const shownPins = new Map<unknown, Pin[]>();

function viewerItem(pin: Pin): ViewerItem {
  return {
    id: String(pin.id),
    url: pin.url,
    name: pin.name,
    video: pin.kind === 'video',
    caption: pin.caption,
    step: pin.ticketId && `Pinned from ${pin.ticketId}`,
  };
}
</script>

<template>
  <section v-if="list.length" class="shelf" aria-labelledby="pinned-head">
    <h2 id="pinned-head" class="head">
      <PinIcon class="icon" />
      Pinned
      <span class="count num">{{ list.length }}</span>
    </h2>
    <TransitionGroup tag="ul" name="pin" class="grid">
      <li v-for="pin in list" :key="pin.id">
        <PinCard :pin="pin" @open="open(pin)" @unpin="unpinning = pin" />
      </li>
    </TransitionGroup>
  </section>

  <ReportViewer :report="report" @close="reportOverlay.close()">
    <template v-if="report" #actions>
      <RouterLink v-if="report.ticketId" :to="`/t/${report.ticketId}`" class="btn btn-sm btn-ghost">
        {{ report.ticketId }}
        <ArrowUpRight />
      </RouterLink>
      <button type="button" class="btn btn-sm btn-ghost" @click="unpinning = report">
        <PinOff />
        Unpin
      </button>
    </template>
  </ReportViewer>
  <MediaViewer
    :items="media"
    :current-id="mediaOverlay.value.value"
    @close="mediaOverlay.close()"
    @show="mediaOverlay.open($event)"
  />
  <UnpinDialog
    :open="unpinning !== null"
    :title="unpinning ? unpinning.caption || unpinning.name : ''"
    :app-name="app.name"
    :original="unpinning?.ticketId ?? null"
    :busy="busy"
    @confirm="confirmUnpin"
    @cancel="unpinning = null"
  />
</template>

<style scoped>
.shelf {
  margin-bottom: var(--s6);
}

.head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  margin-bottom: 4px;
  font-size: var(--text-md);
  font-weight: 600;
}

.icon {
  width: 14px;
  height: 14px;
  color: var(--ink-3);
}

.count {
  color: var(--ink-3);
  font-weight: 500;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: var(--s2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.grid li {
  display: grid;
  min-width: 0;
}

.pin-enter-active,
.pin-leave-active {
  transition:
    opacity 200ms var(--ease-out),
    transform 200ms var(--ease-out);
}

.pin-enter-from,
.pin-leave-to {
  opacity: 0;
  transform: scale(0.96);
}

@media (prefers-reduced-motion: reduce) {
  .pin-enter-active,
  .pin-leave-active {
    transition: none;
  }
}
</style>
