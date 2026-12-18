<script setup lang="ts">
import { ChevronRight, RotateCw } from 'lucide-vue-next';
import { onMounted, onScopeDispose, ref, watch } from 'vue';
import { eventRef } from '../../../src/core/event-refs';
import type { Aside, TicketEvent } from '../../../src/core/types';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import { requestRefresh } from '../composables/live';
import { useHeightMorph } from '../composables/morph';
import { attempt } from '../composables/toast';
import { askAsideAgain } from '../lib/api';
import { entryMarkdown } from '../lib/entry';

// A side question of the owner and, under it, what a copy of the agent's session answered: the body of its entry in
// the timeline. The answer sits in the frame of a comment of the agent, whose voice it is. Placeholders hold its
// place there while the copy reads the conversation. When it lands, the frame glides to its height and it fades in
// over them.
// A question that got no answer says why in the frame, and is asked again from there.
// A long answer read on a later visit shows its first lines only, and unfolds at will: kept, without standing in
// the way of the rest of the timeline. The one just asked is whole, the owner waits for it.
// A follow-up in the thread of another (`followUp`) says when it was asked: the entry around says it of the first.
const props = defineProps<{ event: TicketEvent; aside: Aside; followUp?: boolean }>();

const FOLDED_PX = 72; // about three lines
const WORTH_PX = 48; // more than that hidden, or folding saves nothing

const frame = ref<HTMLElement>();
const fold = ref<HTMLElement>();
const whole = ref<HTMLElement>();
const open = ref(props.aside.asking);
const long = ref(false);
const retrying = ref(false);

// Read as the answer renders, never a frame later: the button that unfolds it comes with what it unfolds, and
// the frame glides to a height that counts it.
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

// The fold glides with its frame: the button under it follows the last line in sight, never ahead of it.
useHeightMorph([frame, fold], () => [open.value, props.aside.asking, props.aside.answer, props.aside.error]);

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
  <div :id="followUp ? eventRef(event.id) : undefined" :class="['aside-exchange', { 'follow-up': followUp }]">
    <p v-if="followUp" class="asked">Follow-up <RelTime :at="event.createdAt" /></p>
    <MarkdownView :source="entryMarkdown(event)" :ticket-id="event.ticketId" small class="question" />
    <div ref="frame" :class="['frame', { failed: aside.error && !aside.asking }]">
      <div
        ref="fold"
        :class="['fold', { foldable: long, folded: long && !open }]"
        :style="{ '--folded': `${FOLDED_PX}px` }"
      >
        <div ref="whole" class="whole">
          <Transition name="read">
            <div v-if="aside.asking" class="reading" role="status">
              <span class="reading-label">Reading the conversation to answer</span>
              <span class="skeleton bar" />
              <span class="skeleton bar short" />
            </div>
          </Transition>
          <Transition name="answered">
            <MarkdownView
              v-if="aside.answer !== null && !aside.asking"
              :source="aside.answer"
              :ticket-id="event.ticketId"
              small
              class="answer"
            />
          </Transition>
          <p v-if="aside.error && !aside.asking" class="no-answer" role="alert">
            <span class="why">No answer: {{ aside.error }}</span>
            <button type="button" class="btn btn-sm" :disabled="retrying" @click="askAgain">
              <RotateCw />Ask again
            </button>
          </p>
        </div>
      </div>
      <button v-if="long" type="button" class="toggle" :aria-expanded="open" @click="open = !open">
        <ChevronRight :class="['chevron', { open }]" aria-hidden="true" />
        {{ open ? 'Show less' : 'Show all' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.aside-exchange {
  display: flex;
  flex-direction: column;
  margin-top: 4px;
}

.follow-up {
  margin-top: var(--s4);
}

.asked {
  display: flex;
  gap: 8px;
  margin-bottom: 2px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.question {
  color: var(--ink);
  font-weight: 500;
}

/* The frame of a comment of the agent (TimelineEntry.vue): the answer is one. */
.frame {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  margin-top: 8px;
  padding: 10px var(--frame-inset);
  border: 1px solid var(--line);
  border-radius: 4px var(--radius-md) var(--radius-md) var(--radius-md);
  background: var(--surface);
}

.frame.failed {
  border-color: color-mix(in srgb, var(--red) 35%, var(--line));
}

.fold {
  align-self: stretch;
}

/* What can fold ends on a fade as tall as --aside-fade: none while whole, its last lines once cut. A length the browser
   knows as one, so that it grows and shrinks with the fold rather than switching. */
@property --aside-fade {
  syntax: '<length>';
  inherits: false;
  initial-value: 0px;
}

.fold.foldable {
  mask-image: linear-gradient(to bottom, black calc(100% - var(--aside-fade)), transparent);
  transition: --aside-fade 420ms var(--ease-out);
}

/* Cut after its first lines: more follows. */
.fold.folded {
  --aside-fade: 3.2em;
  height: var(--folded);
  overflow: hidden;
}

/* Rendered markdown caps itself at the measure: here the frame sets the width. */
.answer {
  max-width: none;
}

/* The placeholders fade out where they stood as the answer fades in over them. */
.whole {
  position: relative;
}

.read-leave-active {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  transition: opacity 240ms var(--ease-out);
}

.read-leave-to {
  opacity: 0;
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

.no-answer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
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
