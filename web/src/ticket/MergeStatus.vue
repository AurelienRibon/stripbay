<script setup lang="ts">
import { GitBranch } from 'lucide-vue-next';
import { computed } from 'vue';
import type { LocalMerge, PullRequest } from '../../../src/core/types';
import { visibleAppOfTicketId } from '../composables/privacy';
import { localMergeProgress, mergeProgress, PR_STATE_META, unapprovedTickets } from '../lib/prs';

// Where the merge of each approved pull request stands: blocked and why, waiting and for what. Where there is no
// GitHub, that of the approved branch.
const props = defineProps<{ ticketId: string; prs: PullRequest[]; localMerge?: LocalMerge | null }>();

// A ticket of a hidden private app is not named.
const lines = computed(() =>
  props.prs.map((pr) => {
    const others = unapprovedTickets(pr, props.ticketId).map((id) =>
      visibleAppOfTicketId(id) ? id : 'another ticket',
    );
    return { pr, progress: mergeProgress(pr, others) };
  }),
);
</script>

<template>
  <ul class="merges">
    <li v-for="{ pr, progress } in lines" :key="pr.url" :class="['merge', `tone-${progress.tone}`]">
      <component :is="PR_STATE_META[pr.state].icon" class="icon" />
      <a :href="pr.url" target="_blank" rel="noopener noreferrer" class="pr">
        <span class="num">PR #{{ pr.number }}</span>
        <span v-if="pr.title" class="title truncate">{{ pr.title }}</span>
      </a>
      <span class="progress">{{ progress.label }}</span>
    </li>
    <li v-if="localMerge" :class="['merge', `tone-${localMergeProgress(localMerge).tone}`]">
      <GitBranch class="icon" />
      <span class="pr">
        <span class="mono truncate">{{ localMerge.branch }}</span>
        <span class="title">into {{ localMerge.base }}</span>
      </span>
      <span class="progress">{{ localMergeProgress(localMerge).label }}</span>
    </li>
  </ul>
</template>

<style scoped>
.merges {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.merge {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 8px;
  font-size: var(--text-md);
}

.icon {
  flex: none;
  align-self: center;
  width: 14px;
  height: 14px;
  color: var(--tone);
}

.pr {
  display: inline-flex;
  gap: 6px;
  min-width: 0;
  font-weight: 600;
}

a.pr:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.title {
  color: var(--ink-2);
  font-weight: 400;
}

.progress {
  color: var(--tone);
  font-weight: 500;
}
</style>
