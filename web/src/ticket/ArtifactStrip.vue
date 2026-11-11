<script setup lang="ts">
import type { Artifact } from '../../../src/core/types';
import type { MediaItem } from './media';
import ArtifactThumb from './ArtifactThumb.vue';

// Every artifact of the ticket in one row, to judge the work before reading the timeline.
defineProps<{ items: MediaItem[] }>();
const emit = defineEmits<{ open: [artifact: Artifact] }>();
</script>

<template>
  <section class="strip" aria-label="All artifacts">
    <h2 class="label">
      Artifacts <span class="num count">{{ items.length }}</span>
    </h2>
    <div class="row">
      <ArtifactThumb
        v-for="item in items"
        :key="item.artifact.id"
        :artifact="item.artifact"
        :height="84"
        @open="emit('open', $event)"
      />
    </div>
  </section>
</template>

<style scoped>
.label {
  display: flex;
  gap: 6px;
  margin-bottom: var(--s2);
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.count {
  color: var(--ink-4);
}

.row {
  display: flex;
  gap: var(--s2);
  padding-bottom: 6px;
  overflow-x: auto;
  scrollbar-width: thin;
}
</style>
