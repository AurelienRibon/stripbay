<script setup lang="ts">
import { ChevronRight, RotateCw } from 'lucide-vue-next';
import { onMounted, onScopeDispose, ref, watch } from 'vue';
import type { Aside, TicketEvent } from '../../../src/core/types';
import MarkdownView from '../components/MarkdownView.vue';
import { requestRefresh } from '../composables/live';
import { useHeightMorph } from '../composables/morph';
import { attempt } from '../composables/toast';
import { askAsideAgain } from '../lib/api';
import { entryMarkdown } from '../lib/entry';

// A side question of the owner and, under it, what a copy of the agent's session answered: the body of its entry in
// the timeline. Placeholders hold the place of the answer while the copy reads the conversation. When it lands,
// their room glides to its height and it fades in. A question that got no answer says why, and is asked again from
// there.
// A long exchange read on a later visit shows its first lines only, and unfolds at will: kept, without standing in
// the way of the rest of the timeline. The one just asked is whole, the owner waits for it.
const props = defineProps<{ event: TicketEvent; aside: Aside }>();

const FOLDED_PX = 96; // about four lines
const WORTH_PX = 48; // more than that hidden, or folding saves nothing

const room = ref<HTMLElement>();
const whole = ref<HTMLElement>();
const open = ref(props.aside.asking);
const long = ref(false);
const retrying = ref(false);

// Read as the exchange renders, never a frame later: the button that unfolds it comes with what it unfolds, and
// the room glides to a height that counts it.
function measure(): void {
  if (whole.value) long.value = whole.value.offsetHeight > FOLDED_PX + WORTH_PX;
}
const resized = new ResizeObserver(measure);
onMounted(() => {
  measure();
  if (whole.value) resized.observe(whole.value);
});
onScopeDispose(() => resized.disconnect());
watch(() => [props.aside.asking, props.aside.answer, props.aside.error], measure, { flush: 'post' });

useHeightMorph(room, () => [open.value, props.aside.asking, props.aside.answer, props.aside.error]);

async function askAgain(): Promise<void> {
  retrying.value = true;
  const asked = await attempt(() => askAsideAgain(props.event.id));
  retrying.value = false;
  if (!asked) return;
  open.value = true;
  requestRefresh();
}
</script>

<template>
  <div ref="room" class="aside-exchange">
    <div :class="['box', { folded: long && !open }]" :style="{ '--folded': `${FOLDED_PX}px` }">
      <div ref="whole" class="whole">
        <MarkdownView :source="entryMarkdown(event)" :ticket-id="event.ticketId" small class="question" />
        <div v-if="aside.asking" class="reading" role="status">
          <span class="reading-label">Reading the conversation to answer</span>
          <span class="skeleton bar" />
          <span class="skeleton bar short" />
        </div>
        <!-- It fades in, and leaves at once: the room glides to a height measured without it. -->
        <Transition name="answered" @leave="(_, done) => done()">
          <MarkdownView
            v-if="aside.answer !== null && !aside.asking"
            :source="aside.answer"
            :ticket-id="event.ticketId"
            small
            class="answer"
          />
        </Transition>
        <p v-if="aside.error && !aside.asking" class="failed" role="alert">
          <span class="why">No answer: {{ aside.error }}</span>
          <button type="button" class="btn btn-sm" :disabled="retrying" @click="askAgain"><RotateCw />Ask again</button>
        </p>
      </div>
    </div>
    <button v-if="long" type="button" class="toggle" :aria-expanded="open" @click="open = !open">
      <ChevronRight :class="['chevron', { open }]" aria-hidden="true" />
      {{ open ? 'Show less' : 'Show all' }}
    </button>
  </div>
</template>

<style scoped>
.aside-exchange {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  margin-top: 4px;
}

.box {
  align-self: stretch;
}

/* Cut after its first lines, the last of them fading out: more follows. */
.box.folded {
  max-height: var(--folded);
  overflow: hidden;
  mask-image: linear-gradient(to bottom, black calc(100% - 2.2lh), transparent);
}

.whole {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* Rendered markdown caps itself at the measure: here the entry sets the width. */
.question,
.answer {
  max-width: none;
}

.question {
  color: var(--ink);
  font-weight: 500;
}

/* The agent's voice, set off from the owner's words by a rule in its color. */
.answer,
.reading,
.failed {
  padding-left: 12px;
  border-left: 2px solid color-mix(in srgb, var(--claude) 45%, transparent);
}

.answer {
  color: var(--ink-2);
}

.answered-enter-active {
  transition: opacity 360ms var(--ease-out) 80ms;
}

.answered-enter-from {
  opacity: 0;
}

.reading {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-block: 2px;
}

.reading-label {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.bar {
  width: 68%;
  height: 0.8em;
}

.bar.short {
  width: 42%;
}

.failed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  border-left-color: color-mix(in srgb, var(--red) 45%, transparent);
  font-size: var(--text-sm);
}

.why {
  flex: 1 1 240px;
  color: var(--red);
  text-wrap: pretty;
}

.toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink-3);
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}

.toggle:hover {
  color: var(--ink-2);
}

.chevron {
  width: 13px;
  height: 13px;
  stroke-width: 2.4;
  transition: transform 120ms var(--ease-out);
}

.chevron.open {
  transform: rotate(90deg);
}
</style>
