<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { Artifact, TicketDetail } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';
import EntryComposer from '../components/EntryComposer.vue';
import MarkdownView from '../components/MarkdownView.vue';
import RelTime from '../components/RelTime.vue';
import ReviewActions from '../components/ReviewActions.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { appsByKey } from '../composables/apps';
import { STATUS_META } from '../lib/meta';
import ArtifactThumb from '../ticket/ArtifactThumb.vue';

// A ticket waiting on the owner, with what he needs to act without opening it: the agent's question
// and an answer box, or the summary, its evidence and the review buttons.
const props = defineProps<{ ticket: TicketDetail }>();

const router = useRouter();
const app = computed(() => appsByKey.value.get(props.ticket.app));
const pivotKind = computed(() => (props.ticket.status === 'blocked' ? 'question' : 'summary'));
const pivot = computed(() => props.ticket.events.findLast((event) => event.kind === pivotKind.value) ?? null);

function openArtifact(artifact: Artifact): void {
  if (artifact.kind === 'link') window.open(artifact.url, '_blank', 'noopener');
  else if (artifact.kind === 'file') window.location.assign(artifact.url);
  else {
    const param = artifact.kind === 'html' ? 'report' : 'media';
    void router.push({ path: `/t/${props.ticket.id}`, query: { [param]: String(artifact.id) } });
  }
}
</script>

<template>
  <article :class="['item', `tone-${STATUS_META[ticket.status].tone}`]">
    <header class="meta">
      <span class="status">
        <StatusIcon :status="ticket.status" />
        {{ ticket.status === 'blocked' ? 'Question' : 'Ready for review' }}
      </span>
      <span v-if="app" class="app"><AppDot :color="app.color" :size="7" />{{ app.name }}</span>
      <span class="id num">{{ ticket.id }}</span>
      <RelTime :at="pivot?.createdAt ?? ticket.updatedAt" class="time" />
    </header>

    <RouterLink :to="`/t/${ticket.id}`" class="title" data-nav>{{ ticket.title }}</RouterLink>

    <div v-if="pivot" class="pivot">
      <p class="pivot-title">{{ pivot.title }}</p>
      <MarkdownView v-if="pivot.body" :source="pivot.body" small class="pivot-body" />
      <div v-if="pivot.artifacts.length" class="thumbs">
        <ArtifactThumb
          v-for="artifact in pivot.artifacts"
          :key="artifact.id"
          :artifact="artifact"
          :height="64"
          @open="openArtifact"
        />
      </div>
    </div>

    <EntryComposer
      v-if="ticket.status === 'blocked'"
      :ticket-id="ticket.id"
      submit-label="Answer"
      placeholder="Your answer. The ticket goes back to todo for an agent."
      then="todo"
      require-text
      compact
      :rows="2"
    />
    <ReviewActions v-else :ticket-id="ticket.id" />
  </article>
</template>

<style scoped>
.item {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: var(--s4) var(--s5) var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.meta {
  display: flex;
  align-items: center;
  gap: 14px;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--tone);
  font-weight: 600;
}

.app {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 500;
  color: var(--ink-2);
}

.id {
  font-weight: 500;
}

.time {
  margin-left: auto;
}

.title {
  font-size: var(--text-xl);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.005em;
  text-wrap: pretty;
}

.title:hover {
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  text-decoration-color: var(--line-strong);
}

.pivot {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 14px 12px;
  border-radius: var(--radius-sm);
  background: var(--tone-soft);
}

.pivot-title {
  font-weight: 600;
  color: var(--ink);
  line-height: 1.4;
}

.pivot-body {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
  color: var(--ink-2);
}

.thumbs {
  display: flex;
  gap: 8px;
  margin-top: 4px;
  overflow-x: auto;
}
</style>
