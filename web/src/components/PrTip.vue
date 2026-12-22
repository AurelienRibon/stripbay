<script setup lang="ts">
import { LoaderCircle } from 'lucide-vue-next';
import { computed } from 'vue';
import { forgeName } from '../../../src/core/pr-rules';
import { prBriefs } from '../composables/briefs';
import { PR_STATE_META, prFacts } from '../lib/prs';
import { now, relativeTime } from '../lib/time';

// The tooltip of a link to a pull request: its title and number, where it stands, then its repository, who opened
// it and when it last moved. Read from GitHub or GitLab as it shows, which takes a moment: it spins meanwhile.
const props = defineProps<{ url: string }>();

prBriefs.load(props.url);

const brief = computed(() => prBriefs.get(props.url));
const failure = computed(() => prBriefs.failure(props.url));
const state = computed(() => (brief.value ? PR_STATE_META[brief.value.state] : null));
const facts = computed(() => (brief.value ? prFacts(brief.value).map((fact) => fact.label) : []));
const diff = computed(() => (brief.value ? `+${count(brief.value.additions)} −${count(brief.value.deletions)}` : ''));
// When it last moved: merged or closed, else opened.
const when = computed(() => {
  if (!brief.value) return '';
  const { createdAt, closedAt } = brief.value;
  const ended = brief.value.state === 'merged' || brief.value.state === 'closed';
  return ended && closedAt
    ? `${brief.value.state} ${relativeTime(closedAt, now.value)}`
    : `opened ${relativeTime(createdAt, now.value)}`;
});
</script>

<script lang="ts">
function count(lines: number): string {
  return lines.toLocaleString('en-GB');
}
</script>

<template>
  <div class="pr-tip">
    <template v-if="brief && state">
      <p class="title">
        <span class="clamped">
          {{ brief.title }}
          <span class="number">#{{ brief.number }}</span>
        </span>
      </p>
      <p class="facts">
        <span class="fact"><component :is="state.icon" :size="12" />{{ state.label }}</span>
        <span v-for="fact in facts" :key="fact">{{ fact }}</span>
        <span class="diff">{{ diff }}</span>
      </p>
      <p class="facts">
        <span>{{ brief.repo }}</span>
        <span>by {{ brief.author }}, {{ when }}</span>
      </p>
    </template>
    <p v-else-if="failure" class="faint">Not read from {{ forgeName(url) }}: {{ failure }}</p>
    <p v-else class="loading"><LoaderCircle :size="12" class="spin" />Please wait, loading…</p>
  </div>
</template>

<style scoped>
/* Same bubble as a ticket's (TicketTip): the page's ink, faded, rather than inks of the page. */
.pr-tip {
  display: grid;
  gap: 3px;
  padding: 3px 1px;
  white-space: normal;
}

p {
  margin: 0;
}

.title {
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.35;
  text-wrap: pretty;
  padding-bottom: 5px;
  margin-bottom: 2px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 18%, transparent);
}

.clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}

.number {
  font-weight: 400;
  color: color-mix(in srgb, currentColor 60%, transparent);
}

.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  color: color-mix(in srgb, currentColor 72%, transparent);
}

.fact,
.loading {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.diff {
  font-variant-numeric: tabular-nums;
}

.loading,
.faint {
  color: color-mix(in srgb, currentColor 60%, transparent);
}

.spin {
  flex: none;
  animation: spin 900ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
