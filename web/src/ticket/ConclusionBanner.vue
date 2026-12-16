<script setup lang="ts">
import { Check, LoaderCircle, RefreshCw, Sparkles, X } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { TicketDetail } from '../../../src/core/types';
import { useContentGlide } from '../app/motion';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import { askConclusion } from '../lib/api';

// What a ticket closed as done came to, at its top, for the owner who comes back to check one thing: what it
// changed in the end, what happened around it (a pull request merged, a server deployed, a report delivered) and
// what it left to him. A language model writes it once the ticket is at rest, from its timeline and the last words
// of its agent, and again when something new is told of it: the banner says one is on its way meanwhile.
// A ticket closed before Stripbay wrote them offers to write its own. The owner asks for another whenever he
// doubts the one he reads. The banner glides to its height as the conclusion comes or changes.
const props = defineProps<{ ticket: TicketDetail }>();

const asking = ref(false);
const conclusion = computed(() => props.ticket.conclusion);
const content = computed(() => conclusion.value?.content ?? null);
const pending = computed(() => asking.value || (conclusion.value?.pending ?? false));
const failure = computed(() => (pending.value ? null : (conclusion.value?.error ?? null)));

const banner = ref<HTMLElement>();
const box = ref<HTMLElement>();
useContentGlide(
  () => banner.value,
  () => box.value,
);

async function write(): Promise<void> {
  asking.value = true;
  if (await attempt(() => askConclusion(props.ticket.id))) requestRefresh();
  asking.value = false;
}
</script>

<script lang="ts">
const WRITTEN_FROM = 'From its timeline and the last words of its agent';
</script>

<template>
  <section ref="banner" class="banner tone-neutral">
    <div ref="box" class="box">
      <header class="head">
        <StatusIcon :status="ticket.status" />
        <span class="label">Done</span>
        <RelTime v-if="ticket.closedAt" :at="ticket.closedAt" class="time" />
        <Transition name="swap" mode="out-in">
          <span v-if="pending" class="writing" role="status">
            <LoaderCircle class="spin" />{{ content ? 'Writing it again' : 'Writing its conclusion' }}
          </span>
          <button
            v-else
            type="button"
            :class="['btn', 'btn-sm', 'aside', { 'btn-ghost': content }]"
            v-tooltip="content ? 'A language model writes it again' : 'A language model reads the ticket and writes it'"
            @click="write"
          >
            <component :is="content ? RefreshCw : Sparkles" />{{ content ? 'Write again' : 'Write its conclusion' }}
          </button>
        </Transition>
      </header>

      <Transition name="swap" mode="out-in">
        <div v-if="content" :key="conclusion?.writtenAt ?? ''" class="conclusion">
          <MarkdownView :source="content.outcome" :ticket-id="ticket.id" class="outcome" />
          <div class="parts">
            <section v-if="content.changes.length" class="part">
              <h3>What changed</h3>
              <ul>
                <li v-for="(change, index) in content.changes" :key="index" class="item">
                  <span class="dot" aria-hidden="true" />
                  <MarkdownView :source="change" :ticket-id="ticket.id" small />
                </li>
              </ul>
            </section>
            <section v-if="content.effects.length" class="part">
              <h3>What happened</h3>
              <ul>
                <li v-for="(effect, index) in content.effects" :key="index" :class="['item', effect.state]">
                  <component
                    :is="effect.state === 'done' ? Check : X"
                    class="mark"
                    :aria-label="effect.state === 'done' ? 'Done' : 'Not done'"
                  />
                  <MarkdownView :source="effect.text" :ticket-id="ticket.id" small />
                </li>
              </ul>
            </section>
          </div>
          <section v-if="content.left.length" class="part left">
            <h3>Left to you</h3>
            <ul>
              <li v-for="(item, index) in content.left" :key="index" class="item">
                <span class="dot" aria-hidden="true" />
                <MarkdownView :source="item" :ticket-id="ticket.id" small />
              </li>
            </ul>
          </section>
          <p class="byline">
            Written by a language model
            <RelTime v-if="conclusion?.writtenAt" :at="conclusion.writtenAt" v-tooltip="WRITTEN_FROM" />
          </p>
        </div>
        <p v-else-if="pending" class="note">
          A language model writes it from the timeline, once the agent of the ticket has wrapped up.
        </p>
      </Transition>

      <p v-if="failure" class="failure" role="alert">Not written: {{ failure }}</p>
    </div>
  </section>
</template>

<style scoped>
.banner {
  padding: 12px var(--frame-inset) 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--tone-soft);
  container-type: inline-size;
}

/* Clipped while it glides to its height. */
.banner.resizing {
  overflow: clip;
}

.box {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 26px;
  font-size: var(--text-sm);
}

.label {
  color: var(--ink);
  font-weight: 600;
}

.time {
  color: var(--ink-3);
}

.aside,
.writing {
  margin-left: auto;
}

.writing {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-3);
}

.writing svg {
  width: 14px;
  height: 14px;
}

.spin {
  animation: spin 900ms linear infinite;
}

.conclusion {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.outcome {
  max-width: none;
  font-size: var(--text-lg);
  font-weight: 600;
  line-height: 1.4;
  text-wrap: pretty;
}

/* Side by side while each column keeps a readable line. */
.parts {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px var(--s8);
}

@container (min-width: 640px) {
  .parts:has(.part + .part) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}

.part h3 {
  margin-bottom: 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.part ul {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.item {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr);
  gap: 8px;
  color: var(--ink);
}

.item :deep(.prose) {
  max-width: none;
  text-wrap: pretty;
}

.dot {
  width: 4px;
  height: 4px;
  margin: 9px auto 0;
  border-radius: 50%;
  background: var(--ink-4);
}

.mark {
  width: 14px;
  height: 14px;
  margin-top: 4px;
  color: var(--green);
}

.not_done .mark {
  color: var(--amber);
}

.left .dot {
  background: var(--amber);
}

.byline,
.note {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.note {
  font-size: var(--text-sm);
  text-wrap: pretty;
}

.failure {
  color: var(--red);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

/* The conclusion that comes fades in while the banner makes room for it. */
.swap-enter-from,
.swap-leave-to {
  opacity: 0;
}

.swap-enter-active {
  transition: opacity 300ms var(--ease-out);
}

.swap-leave-active {
  transition: opacity 150ms ease-out;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}
</style>
