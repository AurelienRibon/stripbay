<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next';
import { computed, onScopeDispose, ref, watch } from 'vue';
import type { TicketEvent } from '../../../src/core/types';
import MarkdownView from '../components/MarkdownView.vue';
import { useHeightMorph } from '../composables/morph';

// What the request of a call auto mode refused says under its title: what a language model made of the call
// (why the agent makes it, what it risks, its actions one by one), then the call as Stripbay requested it, whole.
// Placeholders hold the place of the explanation while the model reads. When it lands, their room glides to the
// height of the explanation, which fades in: the call below slides down rather than jumps. `folded` keeps only the
// why and the risk, the rest behind a button: a request already handled needs no more to be read again.
const props = defineProps<{ request: TicketEvent; folded?: boolean }>();

const read = ref<HTMLElement>();
const told = ref<HTMLElement>();
const explaining = computed(() => props.request.denied?.explaining ?? false);
const explanation = computed(() => props.request.denied?.explanation ?? null);
const unfolded = ref(false);
const whole = computed(() => !props.folded || unfolded.value);

// A long call shows its first lines only, so the reply field stays in sight: the owner unfolds the rest at will.
const callBox = ref<HTMLElement>();
const expanded = ref(false);
const long = ref(false);

function measure(): void {
  const code = callBox.value?.querySelector('pre');
  if (code && !expanded.value) long.value = code.scrollHeight > code.clientHeight + 1;
}

const observer = new ResizeObserver(measure);
watch(callBox, (box, previous) => {
  if (previous) observer.unobserve(previous);
  if (box) observer.observe(box);
});
onScopeDispose(() => observer.disconnect());

useHeightMorph(told, explaining);
useHeightMorph(read, whole);
</script>

<template>
  <div :class="['denied-call', { brief: folded }]">
    <div ref="read" class="read">
      <div ref="told" class="told">
        <div v-if="explaining" class="reading" role="status">
          <span class="reading-label">A language model is reading the call</span>
          <span class="skeleton bar" />
          <span class="skeleton bar short" />
        </div>
        <!-- It fades in, and leaves at once: the room glides to a height measured without it. -->
        <Transition name="explained" @leave="(_, done) => done()">
          <div v-if="!explaining && explanation" class="explanation">
            <dl v-if="explanation.purpose || explanation.risk" class="facts">
              <template v-if="explanation.purpose">
                <dt>Why</dt>
                <dd>{{ explanation.purpose }}</dd>
              </template>
              <template v-if="explanation.risk">
                <dt class="risk">Risk</dt>
                <dd>{{ explanation.risk }}</dd>
              </template>
            </dl>
            <template v-if="whole">
              <ol v-if="explanation.steps.length" class="steps">
                <li v-for="(step, index) in explanation.steps" :key="index" class="step">
                  <code class="code">{{ step.code }}</code>
                  <span class="does">{{ step.does }}</span>
                </li>
              </ol>
              <p class="source">
                Explained by a language model from the call and the agent's last messages. What runs is the call below.
              </p>
            </template>
          </div>
        </Transition>
      </div>
      <div v-if="whole && request.body" ref="callBox" :class="['call-box', { cut: long && !expanded }]">
        <MarkdownView
          :source="request.body"
          :ticket-id="request.ticketId"
          small
          :class="['call', { folded: !expanded }]"
        />
        <button v-if="long" type="button" class="expand" :aria-expanded="expanded" @click="expanded = !expanded">
          {{ expanded ? 'see less' : 'see more' }}
        </button>
      </div>
    </div>
    <button v-if="folded" type="button" class="toggle" :aria-expanded="unfolded" @click="unfolded = !unfolded">
      <ChevronRight :class="['chevron', { open: unfolded }]" aria-hidden="true" />
      {{ unfolded ? 'Hide the call' : 'Show the call' }}
    </button>
  </div>
</template>

<style scoped>
.denied-call,
.read,
.told {
  display: flex;
  flex-direction: column;
}

/* The gap under what is told stays inside its room, so the room glides with it. */
.reading,
.explanation,
.brief .call-box {
  margin-bottom: 10px;
}

.explanation {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.explained-enter-active {
  transition: opacity 360ms var(--ease-out) 80ms;
}

.explained-enter-from {
  opacity: 0;
}

.toggle {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 4px;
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

.facts {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 3px 12px;
  margin: 0;
  font-size: var(--text-md);
  line-height: 1.5;
}

.facts dt {
  color: var(--ink-3);
  font-weight: 600;
}

.facts dt.risk {
  color: var(--red);
}

.facts dd {
  margin: 0;
  color: var(--ink);
  text-wrap: pretty;
}

/* The call taken apart, each action beside what it does: an annotated listing. */
.steps {
  container-type: inline-size;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface);
  counter-reset: step;
}

.step {
  display: grid;
  grid-template-columns: 1.5em minmax(0, 5fr) minmax(0, 4fr);
  gap: 2px 10px;
  align-items: baseline;
  padding: 7px 12px;
  font-size: var(--text-sm);
  line-height: 1.5;
  counter-increment: step;
}

.step + .step {
  border-top: 1px solid var(--line);
}

.step::before {
  content: counter(step);
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}

.code {
  font-family: var(--font-mono);
  font-size: 0.94em;
  color: var(--ink);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.does {
  color: var(--ink-2);
  text-wrap: pretty;
}

@container (max-width: 460px) {
  .step {
    grid-template-columns: 1.5em minmax(0, 1fr);
  }

  .does {
    grid-column: 2;
  }
}

.source {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.reading {
  display: flex;
  flex-direction: column;
  gap: 7px;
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

/* A long command wraps, so the whole of it is read without scrolling sideways. */
.call {
  max-width: none;
  color: inherit;
}

.call :deep(pre) {
  margin-bottom: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* Folded, a call is cut clean after four lines, its fifth holding the link to the rest. */
.call-box {
  position: relative;
}

.call.folded :deep(pre) {
  max-height: calc(5lh + 26px);
  overflow: hidden;
}

.expand {
  padding: 0;
  border: none;
  background: none;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: var(--text-sm);
  line-height: 1.55;
  cursor: pointer;
}

.cut .expand {
  position: absolute;
  right: 1px;
  bottom: 1px;
  left: 1px;
  padding: 0 14px 12px;
  border-radius: 0 0 var(--radius-sm) var(--radius-sm);
  background: var(--surface-2);
  text-align: left;
}

.expand:hover {
  text-decoration: underline;
}
</style>
