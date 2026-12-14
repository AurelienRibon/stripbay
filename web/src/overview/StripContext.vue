<script setup lang="ts">
import { computed } from 'vue';
import { requestHeadline } from '../../../src/core/request-rules';
import type { TicketDetail, TicketEvent } from '../../../src/core/types';
import ClampedBlock from '../components/ClampedBlock.vue';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import { injectNonBreakingSpaces } from '../lib/format';
import { KIND_META } from '../lib/meta';

// How a ticket got where it is, under what its sheet leads with: what the ticket asks, then the last of the
// `steps` journaled on it, the owner's own words among them. A step with more to say unfolds on a click.
const props = defineProps<{ ticket: TicketDetail; steps: TicketEvent[] }>();

const STEPS_SHOWN = 5;

const shown = computed(() => props.steps.slice(-STEPS_SHOWN));
const earlier = computed(() => props.steps.length - shown.value.length);
</script>

<template>
  <div class="context">
    <section v-if="ticket.body" class="part">
      <h3 class="label">The ticket</h3>
      <ClampedBlock :lines="5">
        <MarkdownView :source="ticket.body" :ticket-id="ticket.id" small />
      </ClampedBlock>
    </section>

    <section v-if="shown.length" class="part">
      <h3 class="label">
        Last steps
        <RouterLink v-if="earlier" :to="`/t/${ticket.id}`" class="earlier">{{ earlier }} earlier</RouterLink>
      </h3>
      <ol class="steps">
        <li v-for="step in shown" :key="step.id" :class="`tone-${KIND_META[step.kind].tone}`">
          <component :is="step.body ? 'details' : 'div'">
            <component :is="step.body ? 'summary' : 'div'" class="line">
              <component :is="KIND_META[step.kind].icon" class="kind" />
              <span class="title">
                <span v-if="step.author === 'user'" class="you">You:</span>
                {{ injectNonBreakingSpaces(requestHeadline(step)) }}
              </span>
              <RelTime :at="step.createdAt" class="time" />
            </component>
            <MarkdownView v-if="step.body" :source="step.body" :ticket-id="ticket.id" small class="more" />
          </component>
        </li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.context {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  font-size: var(--text-sm);
}

.label {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 0 4px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.earlier {
  margin-left: auto;
  color: var(--ink-3);
  font-weight: 500;
  letter-spacing: 0;
  text-transform: none;
  text-decoration: underline;
  text-decoration-color: var(--line-strong);
  text-underline-offset: 3px;
}

.earlier:hover {
  color: var(--ink);
}

.steps {
  margin: 0;
  padding: 0;
  list-style: none;
}

.line {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  gap: 8px;
  padding: 3px 0;
  line-height: 1.45;
}

summary.line {
  cursor: pointer;
  list-style: none;
}

summary.line::-webkit-details-marker {
  display: none;
}

/* A step that unfolds says so: its title is underlined in dots. */
summary .title {
  text-decoration: underline dotted var(--line-strong);
  text-underline-offset: 3px;
}

summary:hover .title {
  text-decoration-color: var(--ink-3);
}

.kind {
  width: 13px;
  height: 13px;
  margin-top: 3px;
  color: var(--tone);
}

.title {
  color: var(--ink);
}

.you {
  color: var(--ink-3);
  font-weight: 500;
}

.time {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.more {
  margin: 2px 0 6px 22px;
  color: var(--ink-2);
  font-size: var(--text-sm);
}
</style>
