<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import type { Loop } from '../../../src/core/types';

// A video shown as a GIF is: it plays in a loop without sound, while in sight only. Its box has the shape of the
// video before it loads, so nothing around it moves when it does.
defineProps<{ src: string; loop: Loop }>();

const video = useTemplateRef('video');
let sight: IntersectionObserver | undefined;

onMounted(() => {
  const element = video.value;
  if (!element) return;
  sight = new IntersectionObserver(([entry]) => {
    if (entry?.isIntersecting)
      void element.play().catch(() => undefined); // a pause that comes before it started
    else element.pause();
  });
  sight.observe(element);
});

onBeforeUnmount(() => sight?.disconnect());
</script>

<template>
  <video
    ref="video"
    :src="src"
    :style="{ aspectRatio: `${loop.width} / ${loop.height}` }"
    muted
    loop
    playsinline
    preload="metadata"
  />
</template>
