<script setup lang="ts">
import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-vue-next';
import { computed, onBeforeUnmount, watch } from 'vue';
import ModalDialog from '../components/ModalDialog.vue';
import { vTooltip } from '../composables/tooltip';
import { injectNonBreakingSpaces } from '../lib/format';
import { KIND_META } from '../lib/meta';
import type { MediaItem } from './media';

// Lightbox over every image and video of the ticket, in timeline order. Arrows move, Esc closes.
const props = defineProps<{ items: MediaItem[]; currentId: string | null }>();
const emit = defineEmits<{ close: []; show: [id: string] }>();

const index = computed(() => props.items.findIndex((item) => String(item.artifact.id) === props.currentId));
const current = computed(() => props.items[index.value] ?? null);
const open = computed(() => current.value !== null);

watch(
  open,
  (isOpen) => {
    if (isOpen) window.addEventListener('keydown', onKeydown);
    else window.removeEventListener('keydown', onKeydown);
  },
  { immediate: true },
);
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));

function move(step: number): void {
  const count = props.items.length;
  const next = props.items[(index.value + step + count) % count];
  if (next) emit('show', String(next.artifact.id));
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'ArrowRight') move(1);
  else if (event.key === 'ArrowLeft') move(-1);
}

function onStageClick(event: MouseEvent): void {
  if (event.target === event.currentTarget) emit('close');
}
</script>

<template>
  <ModalDialog :open="open" label="Artifact viewer" size="full" @close="emit('close')">
    <div v-if="current" class="viewer">
      <header class="bar">
        <span class="position num">{{ index + 1 }} / {{ items.length }}</span>
        <span class="name truncate">{{ current.artifact.name }}</span>
        <a
          :href="current.artifact.url"
          target="_blank"
          rel="noopener"
          class="tool"
          v-tooltip="'Open the original'"
          aria-label="Open the original"
        >
          <ExternalLink />
        </a>
        <button type="button" class="tool" aria-label="Close" @click="emit('close')"><X /></button>
      </header>

      <div class="stage" @click="onStageClick">
        <button v-if="items.length > 1" type="button" class="nav prev" aria-label="Previous" @click="move(-1)">
          <ChevronLeft />
        </button>
        <video
          v-if="current.artifact.kind === 'video'"
          :key="current.artifact.id"
          :src="current.artifact.url"
          controls
          autoplay
          playsinline
          class="media"
        />
        <img
          v-else
          :key="current.artifact.id"
          :src="current.artifact.url"
          :alt="current.artifact.caption || current.artifact.name"
          class="media"
        />
        <button v-if="items.length > 1" type="button" class="nav next" aria-label="Next" @click="move(1)">
          <ChevronRight />
        </button>
      </div>

      <footer class="caption">
        <p v-if="current.artifact.caption" class="text">{{ injectNonBreakingSpaces(current.artifact.caption) }}</p>
        <p class="step truncate">{{ KIND_META[current.event.kind].label }}: {{ current.event.title }}</p>
      </footer>
    </div>
  </ModalDialog>
</template>

<style scoped>
.viewer {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  height: 100%;
  color: #f2f4f4;
}

.bar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 4px 12px;
  font-size: var(--text-sm);
}

.position {
  color: rgb(255 255 255 / 0.6);
}

.name {
  flex: 1;
  color: rgb(255 255 255 / 0.85);
}

.tool {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: var(--radius-sm);
  background: rgb(255 255 255 / 0.08);
  color: #fff;
  cursor: pointer;
}

.tool:hover {
  background: rgb(255 255 255 / 0.18);
}

.tool svg {
  width: 16px;
  height: 16px;
}

.stage {
  position: relative;
  display: grid;
  place-items: center;
  min-height: 0;
}

/* The dialog is the viewport minus 48px; the bar and the caption take about 130px of it. */
.media {
  max-width: calc(100% - 120px);
  max-height: calc(100vh - 180px);
  border-radius: var(--radius-sm);
  box-shadow: 0 20px 60px -10px rgb(0 0 0 / 0.6);
  animation: appear 200ms var(--ease-out);
}

@keyframes appear {
  from {
    opacity: 0;
    transform: scale(0.985);
  }
}

.nav {
  position: absolute;
  top: 50%;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-top: -22px;
  border: 0;
  border-radius: 50%;
  background: rgb(255 255 255 / 0.1);
  color: #fff;
  cursor: pointer;
}

.nav:hover {
  background: rgb(255 255 255 / 0.2);
}

.prev {
  left: 4px;
}

.next {
  right: 4px;
}

.caption {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 14px 60px 2px;
  text-align: center;
}

.text {
  max-width: 80ch;
  font-size: var(--text-lg);
}

.step {
  max-width: 80ch;
  color: rgb(255 255 255 / 0.55);
  font-size: var(--text-sm);
}
</style>
