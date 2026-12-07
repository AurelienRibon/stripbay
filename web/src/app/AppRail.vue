<script setup lang="ts">
import { Activity } from 'lucide-vue-next';
import { computed, useId } from 'vue';
import type { App, TicketSummary } from '../../../src/core/types';
import { holdPage } from '../composables/pageReady';
import { isJournaled } from '../lib/activity';
import ActivityFeed from '../overview/ActivityFeed.vue';
import PinShelf from '../pins/PinShelf.vue';
import BlockHead from './BlockHead.vue';
import { isClosed } from './closings';
import ClosedHistory from './ClosedHistory.vue';
import { growIn, shrinkOut } from './motion';
import { appActivity } from './rail';

// The column on the right of an app's list: its pins, what it closed, what its agents journaled, each block once it
// has something to show. Its size depends on the window only and it scrolls on its own: nothing in it ever moves
// the list, or the page.
const props = defineProps<{ app: App; tickets: TicketSummary[] }>();

const activity = appActivity.use(() => props.app.key);
holdPage(() => !activity.loading.value);
const journal = computed(() => (activity.data.value ?? []).filter(isJournaled));
const closedAny = computed(() => props.tickets.some(isClosed));
const activityHead = useId();
</script>

<template>
  <aside class="rail" :aria-label="`About ${app.name}`">
    <PinShelf :app="app" railed />
    <Transition :css="false" @enter="growIn" @leave="shrinkOut">
      <ClosedHistory v-if="closedAny" :app-key="app.key" :tickets="tickets" />
    </Transition>
    <Transition name="activity">
      <section v-if="journal.length" class="activity" :aria-labelledby="activityHead">
        <BlockHead :id="activityHead" :icon="Activity">Activity</BlockHead>
        <div class="feed">
          <ActivityFeed :items="journal" in-app />
        </div>
      </section>
    </Transition>
  </aside>
</template>

<style scoped>
/* Stuck where the page starts, as tall as the window leaves it. Its side margins leave room for what hovers and
   shadows past its blocks, which its scroll would clip. */
.rail {
  position: sticky;
  top: var(--s8);
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--s8) - var(--s12));
  margin: 0 -8px;
  padding: 0 8px;
  overflow-y: auto;
  scrollbar-width: thin;
}

/* Too tall for the window, the column scrolls: its blocks never shrink, not even clipped while they glide. */
.rail > :deep(*) {
  flex-shrink: 0;
}

/* The rest of the height, never less than a few entries: the column scrolls past the blocks above instead. */
.activity {
  display: flex;
  flex: 1 0 240px;
  flex-direction: column;
}

.feed {
  flex: 1;
  min-height: 0;
  margin: 0 -8px;
  padding: 0 8px var(--s10);
  overflow-y: auto;
  scrollbar-width: thin;
  mask-image: linear-gradient(to bottom, #000 calc(100% - var(--s10)), transparent);
}

/* The last block: nothing below to push, it fades. */
.activity-enter-active,
.activity-leave-active {
  transition: opacity 380ms var(--ease-out);
}

.activity-enter-from,
.activity-leave-to {
  opacity: 0;
}
</style>
