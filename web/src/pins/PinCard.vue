<script setup lang="ts">
import { FileCode2, FileText, Link2, PinOff, Play } from 'lucide-vue-next';
import { computed } from 'vue';
import type { Pin } from '../../../src/core/types';
import RelTime from '../components/RelTime.vue';
import { pinFile, vFinderTip } from '../composables/finderTip';
import { ticketTipOf } from '../composables/ticketTip';
import { vTooltip } from '../composables/tooltip';
import { formatBytes, hostname } from '../lib/format';

// A pin on the page of its app: what it is, the ticket it came from, when it was pinned. The whole card opens it,
// its corner unpins it, its file shows in the Finder from the bubble under it. A card above the list; beside it, a
// thumbnail for an image or a video, one line for the rest.
const props = withDefaults(defineProps<{ pin: Pin; shape?: 'card' | 'thumb' | 'line' }>(), { shape: 'card' });
const emit = defineEmits<{ open: []; unpin: [] }>();

const title = computed(() => props.pin.caption || props.pin.name);
const what = computed(() => describe(props.pin));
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
  <article :class="['pin', `shape-${shape}`, `kind-${pin.kind}`]" v-finder-tip="pinFile(pin)">
    <span class="tile">
      <img v-if="pin.kind === 'image'" :src="pin.url" alt="" loading="lazy" />
      <video v-else-if="pin.kind === 'video'" :src="`${pin.url}#t=0.1`" preload="metadata" muted playsinline />
      <FileCode2 v-else-if="pin.kind === 'html'" />
      <Link2 v-else-if="pin.kind === 'link'" />
      <FileText v-else />
      <span v-if="shape === 'thumb' && pin.kind === 'video'" class="play"><Play /></span>
    </span>
    <span class="text">
      <button type="button" class="open" @click="emit('open')">{{ title }}</button>
      <span class="meta truncate">
        <span v-if="shape !== 'thumb'">{{ what }}</span>
        <RouterLink
          v-if="pin.ticketId"
          :to="`/t/${pin.ticketId}`"
          class="source num"
          v-tooltip="ticketTipOf(pin.ticketId)"
          >{{ pin.ticketId }}</RouterLink
        >
        <RelTime v-if="shape !== 'line'" :at="pin.pinnedAt" />
      </span>
    </span>
    <button
      type="button"
      class="unpin btn btn-sm btn-ghost btn-icon"
      aria-label="Unpin"
      v-tooltip="'Unpin'"
      @click="emit('unpin')"
    >
      <PinOff />
    </button>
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

/* The title opens the pin, and its hit area covers the card: the ticket link and the unpin button sit above it. The
   title keeps clear of that button, in the corner; the meta line below takes the full width. */
.open {
  display: -webkit-box;
  margin-right: 22px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink);
  font-weight: 500;
  line-height: 1.3;
  text-align: left;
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

.meta > * + *::before {
  content: '·';
  padding: 0 0.35em;
  color: var(--ink-3);
}

.source,
.meta :deep(.rel-time) {
  position: relative;
  z-index: 1;
}

.unpin {
  z-index: 1;
}

.source {
  color: var(--ink-2);
  font-weight: 500;
}

.source:hover {
  color: var(--accent);
}

.unpin {
  position: absolute;
  top: 4px;
  right: 4px;
  opacity: 0;
  transition: opacity 150ms var(--ease-out);
}

.pin:hover .unpin,
.unpin:focus-visible {
  opacity: 1;
}

@media (hover: none) {
  .unpin {
    opacity: 1;
  }
}

/* An image or a video beside the list: the whole picture, its title and origin under it. */
.shape-thumb {
  flex-direction: column;
  align-items: stretch;
  gap: 0;
  padding: 0;
  overflow: hidden;
}

/* One track the size of the tile, for the picture to fit in whole. */
.shape-thumb .tile {
  position: relative;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  width: auto;
  height: 112px;
  padding: 8px;
  border-radius: 0;
}

.shape-thumb .tile img,
.shape-thumb .tile video {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 100%;
  border-radius: 4px;
  box-shadow: 0 0 0 1px var(--line);
}

/* As on the thumbnails of a ticket (ArtifactThumb). */
.play {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}

.shape-thumb .play svg {
  width: 26px;
  height: 26px;
  padding: 6px;
  border-radius: 50%;
  background: rgb(0 0 0 / 0.55);
  color: #fff;
  fill: #fff;
}

.shape-thumb .text {
  padding: 7px 10px 8px;
}

.shape-thumb .unpin {
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

/* A report, a link or a file beside the list: one line, its title first. */
.shape-line {
  gap: 8px;
  padding: 6px 34px 6px 8px;
}

.shape-line .tile {
  width: 22px;
  height: 22px;
}

.shape-line .tile svg {
  width: 13px;
  height: 13px;
}

.shape-line .text {
  flex-direction: row;
  align-items: baseline;
  gap: 8px;
}

.shape-line .meta {
  flex: none;
  max-width: 50%;
}

.shape-line .unpin {
  top: 50%;
  translate: 0 -50%;
}

.shape-thumb .open,
.shape-line .open {
  display: block;
  margin-right: 0;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
