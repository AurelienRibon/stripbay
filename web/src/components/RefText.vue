<script setup lang="ts">
import { computed, ref } from 'vue';
import { refSourcesOf, useRefLinks } from '../composables/refLinks';
import { splitRefs } from '../lib/refs';

// A plain text, a title, its references linked as in rendered markdown: ticket ids, event ids (e2651), and pull
// request numbers (#12) when written on a ticket (`ticketId`). Each tells more on hover.
const props = defineProps<{ text: string; ticketId?: string }>();

const root = ref<HTMLSpanElement>();
const pieces = computed(() => splitRefs(props.text, refSourcesOf(props.ticketId)));

const { followLink, showTip, hideTip } = useRefLinks(root, pieces);
</script>

<template>
  <span ref="root" @click="followLink" @mouseover="showTip" @focusin="showTip" @mouseout="hideTip" @focusout="hideTip">
    <template v-for="(piece, index) in pieces" :key="index">
      <a
        v-if="piece.ref?.kind === 'pr'"
        :href="piece.ref.href"
        class="pr-ref"
        target="_blank"
        rel="noopener noreferrer"
      >
        {{ piece.text }}
      </a>
      <a v-else-if="piece.ref" :href="piece.ref.href" :class="`${piece.ref.kind}-ref`">{{ piece.text }}</a>
      <template v-else>{{ piece.text }}</template>
    </template>
  </span>
</template>

<style scoped>
/* A reference reads as part of the text, in its colour and weight, and never breaks at its dash. */
a {
  white-space: nowrap;
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  text-decoration-color: var(--ink-4);
}

a.pr-ref {
  color: var(--pr-link);
  text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
}

a:hover {
  text-decoration-color: currentColor;
}
</style>
