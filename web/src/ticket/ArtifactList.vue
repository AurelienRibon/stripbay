<script setup lang="ts">
import { Download, ExternalLink, FileCode2, FileText, Link2 } from 'lucide-vue-next';
import { computed, reactive } from 'vue';
import { opensInTab } from '../../../src/core/artifact-rules';
import type { Artifact } from '../../../src/core/types';
import { prTipOf } from '../composables/prTip';
import { vTooltip } from '../composables/tooltip';
import { formatBytes, hostname, injectNonBreakingSpaces } from '../lib/format';

// The evidence attached to one journal entry, rendered where it belongs: pictures to look at,
// videos to play, reports to open, files to show in a tab or download, links to follow (a pull request tells more on hover).
const props = defineProps<{ artifacts: Artifact[] }>();
const emit = defineEmits<{ media: [artifact: Artifact]; report: [artifact: Artifact] }>();

const images = computed(() => props.artifacts.filter((artifact) => artifact.kind === 'image'));
const videos = computed(() => props.artifacts.filter((artifact) => artifact.kind === 'video'));
const reports = computed(() => props.artifacts.filter((artifact) => artifact.kind === 'html'));
const others = computed(() =>
  props.artifacts.filter((artifact) => artifact.kind === 'file' || artifact.kind === 'link'),
);

// A caption spans at most 1.75 times the width of its picture, known once it loads: thin screenshots sit close.
const imageWidths = reactive(new Map<number, number>());

function measure(image: Artifact, event: Event): void {
  imageWidths.set(image.id, (event.target as HTMLImageElement).width);
}

function widthStyle(image: Artifact): Record<string, string> | undefined {
  const width = imageWidths.get(image.id);
  return width ? { '--image-width': `${width}px` } : undefined;
}

// A file no browser tab can show (an archive, a binary) is downloaded under its own name.
function downloads(item: Artifact): boolean {
  return item.kind === 'file' && !opensInTab(item.mime);
}
</script>

<template>
  <div class="artifacts">
    <div v-if="images.length" class="images">
      <figure
        v-for="image in images"
        :key="image.id"
        class="image"
        :style="widthStyle(image)"
        v-tooltip="image.caption || `Open ${image.name}`"
      >
        <button type="button" class="frame" @click="emit('media', image)">
          <img :src="image.url" :alt="image.caption || image.name" loading="lazy" @load="measure(image, $event)" />
        </button>
        <figcaption v-if="image.caption">{{ injectNonBreakingSpaces(image.caption) }}</figcaption>
      </figure>
    </div>

    <figure v-for="video in videos" :key="video.id" class="video">
      <video :src="video.url" controls preload="metadata" playsinline />
      <figcaption v-if="video.caption">{{ injectNonBreakingSpaces(video.caption) }}</figcaption>
    </figure>

    <div v-for="report in reports" :key="report.id" class="report">
      <span class="report-icon"><FileCode2 /></span>
      <span class="report-text">
        <span class="report-name truncate">{{ report.caption || report.name }}</span>
        <span class="report-meta truncate">
          HTML report<template v-if="report.size">, {{ formatBytes(report.size) }}</template>
        </span>
      </span>
      <button type="button" class="btn btn-sm" @click="emit('report', report)">Open</button>
      <a
        :href="report.url"
        target="_blank"
        rel="noopener"
        class="btn btn-sm btn-ghost btn-icon"
        v-tooltip="'Open in a new tab'"
        aria-label="Open in a new tab"
      >
        <ExternalLink />
      </a>
    </div>

    <ul v-if="others.length" class="others">
      <li v-for="item in others" :key="item.id">
        <a
          :href="item.url"
          :target="downloads(item) ? undefined : '_blank'"
          rel="noopener noreferrer"
          :download="downloads(item) ? item.name : undefined"
          class="other"
          v-tooltip="item.kind === 'link' ? prTipOf(item.url) : undefined"
        >
          <Link2 v-if="item.kind === 'link'" />
          <Download v-else-if="downloads(item)" />
          <FileText v-else />
          <span class="truncate">{{ item.kind === 'link' ? item.name : item.caption || item.name }}</span>
          <span class="other-meta">{{
            item.kind === 'link' ? hostname(item.url) : item.size !== null ? formatBytes(item.size) : ''
          }}</span>
        </a>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.artifacts {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

figure {
  margin: 0;
}

figcaption {
  margin-top: 6px;
  color: var(--ink-3);
  font-size: var(--text-sm);
  line-height: 1.4;
}

.images {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}

.image {
  max-width: 320px;
}

.image figcaption {
  display: -webkit-box;
  max-width: calc(var(--image-width, 180px) * 1.75);
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.frame {
  display: block;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  overflow: hidden;
  cursor: zoom-in;
  transition: box-shadow 150ms var(--ease-out);
}

.frame:hover {
  box-shadow: var(--shadow-md);
}

.frame img {
  height: 168px;
  width: auto;
  max-width: 320px;
  object-fit: cover;
  object-position: top;
}

.video video {
  width: auto;
  max-width: min(100%, 560px);
  max-height: 420px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: #000;
}

.report {
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: 560px;
  padding: 10px 10px 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.report-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: var(--radius-sm);
  background: var(--violet-soft);
  color: var(--violet);
}

.report-icon svg {
  width: 18px;
  height: 18px;
}

.report-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.report-name {
  font-weight: 500;
}

.report-meta {
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.others {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.other {
  display: flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  max-width: 100%;
  padding: 3px 6px;
  margin-left: -6px;
  border-radius: var(--radius-sm);
  color: var(--accent);
  font-size: var(--text-md);
}

.other:hover {
  background: var(--accent-soft);
}

.other svg {
  flex: none;
  width: 14px;
  height: 14px;
}

.other-meta {
  flex: none;
  color: var(--ink-3);
  font-size: var(--text-sm);
}
</style>
