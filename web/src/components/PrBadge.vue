<script setup lang="ts">
import { GitPullRequest } from 'lucide-vue-next';
import { computed } from 'vue';
import type { PullRequest } from '../../../src/core/types';
import { vTooltip } from '../composables/tooltip';
import { mostUrgent, PR_STATE_META, prSentence, prTone } from '../lib/prs';

// The pull requests of a ticket in a few characters: colored by their worst news, detailed on hover.
// A single one links to GitHub.
const props = defineProps<{ prs: PullRequest[] }>();

const only = computed(() => (props.prs.length === 1 ? props.prs[0] : undefined));
const tone = computed(() => mostUrgent(props.prs.map(prTone)));
const icon = computed(() => (only.value ? PR_STATE_META[only.value.state].icon : GitPullRequest));
const title = computed(() => props.prs.map(prSentence).join('\n'));
</script>

<template>
  <a
    v-if="only"
    :href="only.url"
    target="_blank"
    rel="noopener noreferrer"
    :class="['pr-badge', 'pr-link', `tone-${tone}`]"
    v-tooltip="title"
  >
    <component :is="icon" />
    <span class="num">#{{ only.number }}</span>
  </a>
  <span v-else-if="prs.length" :class="['pr-badge', `tone-${tone}`]" v-tooltip="title">
    <component :is="icon" />
    <span class="num">{{ prs.length }} PRs</span>
  </span>
</template>

<style scoped>
.pr-badge {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--tone);
  font-size: var(--text-sm);
  font-weight: 500;
  white-space: nowrap;
}

.pr-badge svg {
  flex: none;
  width: 13px;
  height: 13px;
}

.pr-link:hover .num {
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
