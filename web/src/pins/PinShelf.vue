<script setup lang="ts">
import { ArrowUpRight, Pin as PinIcon, PinOff } from 'lucide-vue-next';
import { computed, ref, useId } from 'vue';
import type { App, Pin } from '../../../src/core/types';
import BlockHead from '../app/BlockHead.vue';
import { growIn, shrinkOut, useHeightGlide } from '../app/motion';
import { pinFile } from '../composables/finderTip';
import { useOverlay } from '../composables/overlay';
import { holdPage } from '../composables/pageReady';
import { isMedia, type ViewerItem } from '../ticket/media';
import MediaViewer from '../ticket/MediaViewer.vue';
import ReportViewer from '../ticket/ReportViewer.vue';
import RevealInFinder from '../ticket/RevealInFinder.vue';
import PinCard from './PinCard.vue';
import { appPins, removePin } from './pinning';
import UnpinDialog from './UnpinDialog.vue';

// The artifacts kept on the page of the app, the latest first: hidden while there are none. They open as in a
// ticket, in overlays the address holds (?report=<pin id>, ?media=<pin id>). Above the list, cards; in the column
// beside it (`railed`), thumbnails of the images and videos, a line for the rest, the first few until Show all.
const props = defineProps<{ app: App; railed?: boolean }>();

const pins = appPins.use(() => props.app.key);
holdPage(() => !pins.loading.value);
const list = computed(() => pins.data.value ?? []);
const headId = useId();

const allShown = ref(false);
const shown = computed(() => (props.railed && !allShown.value ? list.value.slice(0, RAILED_PINS) : list.value));
const thumbs = computed(() => shown.value.filter(isMedia));
const lines = computed(() => shown.value.filter((pin) => !isMedia(pin)));
// Pins come and go, and the shelf glides to its new height: what is below follows rather than jumps.
const shelf = ref<HTMLElement>();
useHeightGlide(
  () => shelf.value,
  () => `${shown.value.map((pin) => pin.id)} ${list.value.length > RAILED_PINS}`,
);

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
const RAILED_PINS = 6;

function viewerItem(pin: Pin): ViewerItem {
  return {
    id: String(pin.id),
    url: pin.url,
    name: pin.name,
    video: pin.kind === 'video',
    caption: pin.caption,
    step: pin.ticketId && `Pinned from ${pin.ticketId}`,
    file: pinFile(pin),
  };
}

// A pin on its way out stays where it is, out of the flow: the others glide into its place at once (pin-move).
function holdPlace(el: Element): void {
  if (!(el instanceof HTMLElement)) return;
  const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = el;
  Object.assign(el.style, {
    position: 'absolute',
    left: `${offsetLeft}px`,
    top: `${offsetTop}px`,
    width: `${offsetWidth}px`,
    height: `${offsetHeight}px`,
  });
}
</script>

<template>
  <Transition :css="false" @enter="growIn" @leave="shrinkOut">
    <section v-if="list.length" ref="shelf" :class="['shelf', { railed }]" :aria-labelledby="headId">
      <BlockHead :id="headId" :icon="PinIcon" :note="list.length">Pinned</BlockHead>
      <template v-if="railed">
        <TransitionGroup tag="ul" name="pin" class="thumbs" @before-leave="holdPlace">
          <li v-for="pin in thumbs" :key="pin.id">
            <PinCard :pin="pin" shape="thumb" @open="open(pin)" @unpin="unpinning = pin" />
          </li>
        </TransitionGroup>
        <TransitionGroup tag="ul" name="pin" class="lines" @before-leave="holdPlace">
          <li v-for="pin in lines" :key="pin.id">
            <PinCard :pin="pin" shape="line" @open="open(pin)" @unpin="unpinning = pin" />
          </li>
        </TransitionGroup>
        <button
          v-if="list.length > RAILED_PINS"
          type="button"
          class="all btn btn-sm btn-ghost"
          :aria-expanded="allShown"
          @click="allShown = !allShown"
        >
          {{ allShown ? 'Show fewer' : 'Show all' }}
          <span v-if="!allShown" class="num">{{ list.length }}</span>
        </button>
      </template>
      <TransitionGroup v-else tag="ul" name="pin" class="grid" @before-leave="holdPlace">
        <li v-for="pin in list" :key="pin.id">
          <PinCard :pin="pin" @open="open(pin)" @unpin="unpinning = pin" />
        </li>
      </TransitionGroup>
    </section>
  </Transition>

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
      <RevealInFinder :file="{ pin: report.id }" labelled class="btn btn-sm btn-ghost" />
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
  padding-bottom: var(--s6);
}

.railed {
  padding-bottom: var(--s8);
}

.resizing {
  overflow: hidden;
}

.grid,
.thumbs,
.lines {
  position: relative;
  margin: 0;
  padding: 0;
  list-style: none;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: var(--s2);
}

/* Two thumbnails a row, 172 px each in the 360 px column. */
.thumbs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--s4);
}

.lines {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}

.thumbs:not(:empty) + .lines:not(:empty) {
  margin-top: var(--s2);
}

.grid li,
.thumbs li,
.lines li {
  display: grid;
  min-width: 0;
}

.all {
  margin: var(--s2) 0 0 -8px;
  color: var(--ink-2);
}

.all .num {
  color: var(--ink-3);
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

/* The pins that stay glide to their new places, as long as the shelf takes to its new height (MS.open). */
.pin-move {
  transition: transform 380ms cubic-bezier(0.45, 0, 0.2, 1);
}

@media (prefers-reduced-motion: reduce) {
  .pin-enter-active,
  .pin-leave-active,
  .pin-move {
    transition: none;
  }
}
</style>
