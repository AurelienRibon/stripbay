<script setup lang="ts">
import { Check, LoaderCircle, RefreshCw, Sparkles } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { ConclusionContent, TicketDetail } from '../../../src/core/types';
import { useContentGlide } from '../app/motion';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import { askConclusion } from '../lib/api';

// What a ticket closed as done changed outside its code, at its top, for the owner who makes sure he forgets
// nothing: two short lists, its side effects (a server deployed, a constant set in production, a service
// restarted) and what it left to do, both empty for most tickets. A language model writes it once the ticket is
// at rest, from its timeline and the last words of its agent, and again when something new is told of it: the
// banner says one is on its way meanwhile.
// A ticket closed before Stripbay wrote them offers to write its own. The owner asks for another whenever he
// doubts the one he reads. The banner glides to its height as the conclusion comes or changes.
const props = defineProps<{ ticket: TicketDetail }>();

const asking = ref(false);
const conclusion = computed(() => props.ticket.conclusion);
const content = computed(() => conclusion.value?.content ?? null);
const pending = computed(() => asking.value || (conclusion.value?.pending ?? false));
const failure = computed(() => (pending.value ? null : (conclusion.value?.error ?? null)));
const nothing = computed(() => (content.value ? nothingToReport(content.value) : ''));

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

// What the byline says of an empty list, before "Written by a language model".
function nothingToReport({ effects, left }: ConclusionContent): string {
  if (!effects.length && !left.length) return 'No side effect, nothing left to do. ';
  if (!effects.length) return 'No side effect. ';
  return left.length ? '' : 'Nothing left to do. ';
}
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
          <section v-if="content.effects.length" class="part">
            <h3>Side effects</h3>
            <ul>
              <li v-for="(item, index) in content.effects" :key="index" class="item">
                <Check class="mark" aria-hidden="true" />
                <MarkdownView :source="item" :ticket-id="ticket.id" small />
              </li>
            </ul>
          </section>
          <section v-if="content.left.length" class="part left">
            <h3>Left to do</h3>
            <ul>
              <li v-for="(item, index) in content.left" :key="index" class="item">
                <span class="dot" aria-hidden="true" />
                <MarkdownView :source="item" :ticket-id="ticket.id" small />
              </li>
            </ul>
          </section>
          <p class="byline">
            {{ nothing }}Written by a language model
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
  width: 5px;
  height: 5px;
  margin: 8px auto 0;
  border-radius: 50%;
  background: var(--amber);
}

.mark {
  width: 14px;
  height: 14px;
  margin-top: 4px;
  color: var(--green);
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
