<script setup lang="ts">
import { FileCode2, FileText, Link2, Pin, Play } from 'lucide-vue-next';
import type { Artifact } from '../../../src/core/types';
import { artifactFile, vFinderTip } from '../composables/finderTip';
import { vTooltip } from '../composables/tooltip';
import { hostname } from '../lib/format';

// A fixed-height preview of any artifact, for strips and the overview, with a pin once pinned to its app. Clicking it
// emits `open`; its file shows in the Finder from the bubble under it.
defineProps<{ artifact: Artifact; height?: number }>();
const emit = defineEmits<{ open: [artifact: Artifact] }>();
</script>

<template>
  <button
    type="button"
    :class="['thumb', `kind-${artifact.kind}`]"
    :style="{ '--h': `${height ?? 72}px` }"
    v-tooltip="artifact.caption || artifact.name"
    v-finder-tip="artifactFile(artifact)"
    @click="emit('open', artifact)"
  >
    <img v-if="artifact.kind === 'image'" :src="artifact.url" :alt="artifact.caption || artifact.name" loading="lazy" />
    <template v-else-if="artifact.kind === 'video'">
      <video :src="`${artifact.url}#t=0.1`" preload="metadata" muted playsinline />
      <span class="play"><Play /></span>
    </template>
    <span v-else class="card">
      <FileCode2 v-if="artifact.kind === 'html'" />
      <Link2 v-else-if="artifact.kind === 'link'" />
      <FileText v-else />
      <span class="label truncate">{{
        artifact.kind === 'link' ? hostname(artifact.url) : artifact.caption || artifact.name
      }}</span>
    </span>
    <span v-if="artifact.pinId !== null" class="pinned" aria-label="Pinned"><Pin /></span>
  </button>
</template>

<style scoped>
.thumb {
  position: relative;
  flex: none;
  display: block;
  height: var(--h);
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  overflow: hidden;
  cursor: zoom-in;
  transition:
    border-color 150ms var(--ease-out),
    box-shadow 150ms var(--ease-out);
}

.thumb:hover {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-md);
}

.thumb img,
.thumb video {
  height: 100%;
  width: auto;
  max-width: calc(var(--h) * 2);
  min-width: calc(var(--h) * 0.75);
  object-fit: cover;
}

.play {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
}

.play svg {
  width: 26px;
  height: 26px;
  padding: 6px;
  border-radius: 50%;
  background: rgb(0 0 0 / 0.55);
  color: #fff;
  fill: #fff;
}

.kind-html,
.kind-file,
.kind-link {
  cursor: pointer;
}

.card {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: flex-start;
  gap: 6px;
  width: calc(var(--h) * 1.6);
  height: 100%;
  padding: 10px;
  color: var(--ink-2);
  text-align: left;
}

.card svg {
  width: 18px;
  height: 18px;
  color: var(--ink-3);
}

.kind-html .card svg {
  color: var(--violet);
}

.pinned {
  position: absolute;
  top: 4px;
  right: 4px;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  color: var(--accent);
}

.pinned svg {
  width: 10px;
  height: 10px;
  fill: currentColor;
}

.label {
  max-width: 100%;
  font-size: var(--text-xs);
  font-weight: 500;
}
</style>
