<script setup lang="ts">
import { computed, ref } from 'vue';
import { requestHeadline } from '../../../src/core/request-rules';
import type { TicketEvent } from '../../../src/core/types';
import RefText from '../components/RefText.vue';
import { useHeightMorph } from '../composables/morph';
import { useRetypedHeadline } from '../composables/retype';
import { injectNonBreakingSpaces } from '../lib/format';

// What a request asks, inside the line its parent styles. When a language model explains the call, a caret retypes
// the headline Stripbay wrote into the model's words. The new headline holds its place, hidden, while the line
// glides to its height: what is below never jumps. With `links`, the ids it names link to their page: only outside
// a link of its own.
const props = defineProps<{ request: TicketEvent; links?: boolean }>();

const root = ref<HTMLElement>();
const headline = computed(() => injectNonBreakingSpaces(requestHeadline(props.request)));
const retyped = useRetypedHeadline(() => props.request);

useHeightMorph(root, headline);
</script>

<template>
  <span ref="root" class="headline">
    <span :class="{ held: retyped !== null }">
      <RefText v-if="links" :text="headline" :ticket-id="request.ticketId" />
      <template v-else>{{ headline }}</template>
    </span>
    <span v-if="retyped !== null" class="retyped" aria-hidden="true"
      >{{ injectNonBreakingSpaces(retyped) }}<span class="caret"
    /></span>
  </span>
</template>

<style scoped>
.headline {
  position: relative;
  display: block;
}

/* Still read by screen readers, and it keeps the room of the headline. */
.held,
.held :deep(a) {
  color: transparent;
  text-decoration-color: transparent;
}

.retyped {
  position: absolute;
  inset: 0;
}

.caret {
  display: inline-block;
  width: 2px;
  height: 1.1em;
  margin-left: 1px;
  vertical-align: -0.15em;
  border-radius: 1px;
  background: var(--accent);
}
</style>
