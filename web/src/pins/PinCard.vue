<script setup lang="ts">
import { FileCode2, FileText, Link2 } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import { pinTitle } from '../../../src/core/pin-rules';
import type { Pin } from '../../../src/core/types';
import RelTime from '../components/RelTime.vue';
import { ticketTipOf } from '../composables/ticketTip';
import { vTooltip } from '../composables/tooltip';
import { formatBytes, hostname } from '../lib/format';
import { pinTip } from '../ticket/artifactTip';
import LoopVideo from '../ticket/LoopVideo.vue';
import { thumbnailUrl } from '../ticket/media';
import PinTitleField from './PinTitleField.vue';

// A pin on the page of its app: what it is, the ticket it came from, when it was pinned. The whole card opens it,
// its tooltip holds the rest: open in a new tab, show in the Finder, rename it in place, unpin.
const props = defineProps<{ pin: Pin; rename: (title: string) => Promise<boolean> }>();
const emit = defineEmits<{ open: []; unpin: [] }>();

const renaming = ref(false);
const what = computed(() => describe(props.pin));
const tip = computed(() =>
  renaming.value
    ? undefined
    : pinTip(props.pin, {
        open: () => emit('open'),
        rename: () => (renaming.value = true),
        unpin: () => emit('unpin'),
      }),
);
</script>

<script lang="ts">
function describe(pin: Pin): string {
  if (pin.kind === 'html') return 'Report';
  if (pin.kind === 'image') return 'Image';
  if (pin.kind === 'video') return 'Video';
  if (pin.kind === 'link') return hostname(pin.url);
  return pin.size === null ? 'File' : formatBytes(pin.size);
}
</script>

<template>
  <article :class="['pin', `kind-${pin.kind}`]" v-tooltip.interactive="tip">
    <span class="tile">
      <img v-if="pin.kind === 'image'" :src="thumbnailUrl(pin)" alt="" loading="lazy" />
      <LoopVideo v-else-if="pin.loop" :src="pin.url" :loop="pin.loop" />
      <video v-else-if="pin.kind === 'video'" :src="`${pin.url}#t=0.1`" preload="metadata" muted playsinline />
      <FileCode2 v-else-if="pin.kind === 'html'" />
      <Link2 v-else-if="pin.kind === 'link'" />
      <FileText v-else />
    </span>
    <span class="text">
      <PinTitleField v-if="renaming" :pin="pin" :save="rename" @close="renaming = false" />
      <button v-else type="button" class="open" @click="emit('open')">{{ pinTitle(pin) }}</button>
      <span class="meta truncate">
        {{ what }}
        <template v-if="pin.ticketId">
          ·
          <RouterLink :to="`/t/${pin.ticketId}`" class="source callsign" v-tooltip="ticketTipOf(pin.ticketId)">{{
            pin.ticketId
          }}</RouterLink>
        </template>
        · <RelTime :at="pin.pinnedAt" />
      </span>
    </span>
  </article>
</template>

<style scoped>
.pin {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  transition:
    border-color 150ms var(--ease-out),
    box-shadow 150ms var(--ease-out);
}

.pin:hover {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-md);
}

.tile {
  flex: none;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--ink-3);
  overflow: hidden;
}

.tile svg {
  width: 18px;
  height: 18px;
}

.tile img,
.tile video {
  width: 100%;
  height: 100%;
  min-height: 0; /* a clip comes with its shape, which would stretch the tile to it */
  object-fit: cover;
  object-position: top;
}

.kind-html .tile {
  background: var(--violet-soft);
  color: var(--violet);
}

.kind-link .tile {
  background: var(--accent-soft);
  color: var(--accent);
}

.text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

/* The title opens the pin, and its hit area covers the card: the ticket link sits above it. */
.open {
  display: -webkit-box;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink);
  font-weight: 500;
  line-height: 1.3;
  text-align: left;
  text-wrap: pretty;
  overflow: hidden;
  overflow-wrap: anywhere;
  cursor: pointer;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.open::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
}

.open:focus-visible {
  outline: none;
}

.pin:has(.open:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.meta {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.source,
.meta :deep(.rel-time) {
  position: relative;
  z-index: 1;
}

.source {
  color: var(--ink-2);
  font-weight: 500;
}

.source:hover {
  color: var(--accent);
}
</style>
