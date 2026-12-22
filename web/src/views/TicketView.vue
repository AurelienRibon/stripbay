<script setup lang="ts">
import { ArrowLeft, ArrowUpRight, X } from 'lucide-vue-next';
import { computed, inject, ref, watch } from 'vue';
import { useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import type { Artifact, TicketPatch } from '../../../src/core/types';
import { PLACE_COLUMNS_QUERY, PLACE_SCROLLER, PLACE_SPREAD_QUERY } from '../app/place';
import AppDot from '../components/AppDot.vue';
import EntryComposer from '../components/EntryComposer.vue';
import PriorityMenu from '../components/PriorityMenu.vue';
import StateMessage from '../components/StateMessage.vue';
import StatusMenu from '../components/StatusMenu.vue';
import TypeMenu from '../components/TypeMenu.vue';
import { apps, appsByKey } from '../composables/apps';
import { useDraft } from '../composables/drafts';
import { requestRefresh } from '../composables/live';
import { useOverlay } from '../composables/overlay';
import { useLeaveTicket } from '../composables/leave';
import { useMediaQuery } from '../composables/mediaQuery';
import { holdPage } from '../composables/pageReady';
import { useLanded } from '../composables/pageTransition';
import { isVisible, visibleAppOfTicketId } from '../composables/privacy';
import { usePageTitle } from '../composables/title';
import { attempt } from '../composables/toast';
import { addEntry, updateTicket } from '../lib/api';
import { commentEntry } from '../lib/entry';
import PinToggle from '../pins/PinToggle.vue';
import { provideAgentTicker } from '../ticket/agentTicker';
import ArtifactStrip from '../ticket/ArtifactStrip.vue';
import { provideAsides } from '../ticket/asides';
import { awaitedEvent } from '../ticket/awaitedEvent';
import ContextPanel from '../ticket/ContextPanel.vue';
import CopyableId from '../ticket/CopyableId.vue';
import DescriptionBlock from '../ticket/DescriptionBlock.vue';
import { foldAway, unfold } from '../ticket/fold';
import { useHeldColumns } from '../ticket/heldColumns';
import InlineTitle from '../ticket/InlineTitle.vue';
import LatestControl from '../ticket/LatestControl.vue';
import { artifactsOf, isMedia, viewerItem } from '../ticket/media';
import MediaViewer from '../ticket/MediaViewer.vue';
import ReportViewer from '../ticket/ReportViewer.vue';
import RevealInFinder from '../ticket/RevealInFinder.vue';
import RequestBanner from '../ticket/RequestBanner.vue';
import { TICKET_HEADER_ID } from '../ticket/revealEvent';
import StatusBanner from '../ticket/StatusBanner.vue';
import TagEditor from '../ticket/TagEditor.vue';
import { ticketData } from '../ticket/ticketData';
import TicketTimeline from '../ticket/TicketTimeline.vue';
import { useViewHold } from '../ticket/viewHold';

// The page of a ticket. Beside the list of its app (app/place.ts), it is the same ticket in the place the list
// gives it: scrolled by the place, with the way out of it and to its own page in its header.
const props = defineProps<{ ticketId: string }>();

const COMMENT = 'Comment'; // the label of the comment box, which keeps its draft under it (EntryComposer)

defineOptions({ beforeRouteEnter: prefetch, beforeRouteUpdate: prefetch });

const scroller = inject(PLACE_SCROLLER, null);
const placed = scroller !== null;
// One column, the context panel between the banner and the content: in a narrow window, or a narrow place.
const narrow = useMediaQuery(placed ? `not ${PLACE_COLUMNS_QUERY}` : '(max-width: 1180px)');
// Three columns, the timeline beside the description: on a large screen, larger with the list beside the ticket.
const spread = useMediaQuery(placed ? PLACE_SPREAD_QUERY : '(min-width: 2560px)');

const detail = ticketData.use(() => props.ticketId);
// A ticket of a hidden private app reads as missing, once the apps tell which ones are private.
const ticket = computed(() => (detail.data.value && isVisible(detail.data.value) ? detail.data.value : undefined));
const missing = computed(
  () => detail.notFound.value || (detail.data.value !== undefined && !ticket.value && !apps.loading.value),
);
const app = computed(() => (ticket.value ? appsByKey.value.get(ticket.value.app) : undefined));
holdPage(() => !detail.loading.value);
// The timeline, the longest part of a ticket, comes once the ticket has landed on screen.
const landed = useLanded(() => props.ticketId);

// An id the ticket had under a former prefix of its app finds it: the address takes its current one.
const route = useRoute();
const router = useRouter();
const leave = useLeaveTicket();
watch(
  () => detail.data.value?.id,
  (id) => {
    if (id && id !== props.ticketId.toUpperCase() && !placed)
      void router.replace({ name: 'ticket', params: { ticketId: id }, query: route.query, hash: route.hash });
  },
  { immediate: true },
);
// In the place, the title of the tab stays the one of the list.
if (!placed)
  usePageTitle(() => (ticket.value ? `${ticket.value.id} ${ticket.value.title}` : props.ticketId.toUpperCase()));

// Overlays are query parameters (?media=<artifact id>, ?report=<artifact id>): deep-linkable.
const mediaOverlay = useOverlay('media');
const reportOverlay = useOverlay('report');
const artifacts = computed(() => artifactsOf(ticket.value?.events ?? []));
const media = computed(() => artifacts.value.filter((item) => isMedia(item.artifact)).map(viewerItem));
const report = computed(
  () => artifacts.value.find((item) => String(item.artifact.id) === reportOverlay.value.value)?.artifact ?? null,
);
const journalCount = computed(() => ticket.value?.events.filter((event) => event.kind !== 'system').length ?? 0);
const missingApp = computed(() => visibleAppOfTicketId(props.ticketId));
const retrying = ref(false);
// The question or summary waiting for the owner carries its own box, at the top and in the timeline: the comment
// box makes way. One being written when the agent hands over stays, to be sent.
const awaited = computed(() => (ticket.value ? awaitedEvent(ticket.value) : null));
const commentDraft = useDraft(() => ticket.value?.id ?? props.ticketId, COMMENT);
// A comment just posted is followed: the page glides down to it and goes Live for the replies. Each ticket gets a
// control of its own: another ticket opened from this one starts at its top, whatever this one followed.
const latest = ref<InstanceType<typeof LatestControl>>();
// What the agent at work does now, at the bottom of the timeline and in its card, which takes the owner down there.
const ticker = provideAgentTicker(() => ticket.value, goToEnd);
// The banners above the content turn into others and grow as the ticket moves and its agent speaks: scrolled past,
// they leave the content where it is on screen. Spread, the timeline stands beside them: scrolling would move it.
const content = ref<HTMLElement>();
useViewHold(
  () => ticket.value?.id,
  () => (spread.value ? undefined : content.value),
  () => scroller?.value,
  () => [ticket.value, ticker.said.value?.at],
);
const header = ref<HTMLElement>();
const lead = ref<HTMLElement>();
const timeline = ref<HTMLElement>();
useHeldColumns(header, lead, timeline);
// A side question just asked is the last entry of the timeline, its answer on its way.
provideAsides(goToEnd);

// Down to the latest entries and the comment box: the page follows from there, the place only goes there.
function goToEnd(): void {
  const place = scroller?.value;
  if (place) place.scrollTo({ top: place.scrollHeight, behavior: 'instant' });
  else latest.value?.goToEnd();
}

async function retry(): Promise<void> {
  retrying.value = true;
  await detail.reload();
  retrying.value = false;
}

// Resolves to false when the save failed (a toast says why), so editors keep the draft.
async function save(patch: TicketPatch): Promise<boolean> {
  const updated = await attempt(() => updateTicket(props.ticketId, patch));
  if (!updated) return false;
  detail.data.value = updated;
  requestRefresh();
  return true;
}

// Files given in the description editor join the ticket as a comment that carries them.
async function attach(files: File[]): Promise<boolean> {
  const attached = await attempt(() => addEntry(props.ticketId, commentEntry('', files), files));
  if (attached) requestRefresh();
  return attached !== null;
}

function openArtifact(artifact: Artifact): void {
  if (isMedia(artifact)) mediaOverlay.open(String(artifact.id));
  else if (artifact.kind === 'html') reportOverlay.open(String(artifact.id));
  else window.open(artifact.url, '_blank', 'noopener');
}
</script>

<script lang="ts">
function prefetch(to: RouteLocationNormalized): Promise<void> {
  return ticketData.prefetch(String(to.params.ticketId));
}
</script>

<template>
  <div :class="['page', { stacked: narrow, wide: placed && !narrow, spread }]">
    <StateMessage v-if="missing" :title="`${ticketId.toUpperCase()} not found`" class="missing">
      It was deleted, or never existed.
      <RouterLink v-if="missingApp" :to="`/a/${missingApp.key}`" class="btn btn-sm"
        >Open {{ missingApp.name }}</RouterLink
      >
      <RouterLink v-else to="/" class="btn btn-sm">Go to the overview</RouterLink>
    </StateMessage>

    <StateMessage
      v-else-if="detail.error.value && !ticket"
      :title="`Could not open ${ticketId.toUpperCase()}`"
      tone="error"
      class="missing"
    >
      {{ detail.error.value }}
      <button type="button" class="btn btn-sm" :disabled="retrying" @click="retry">Retry</button>
    </StateMessage>

    <div v-else-if="!ticket" class="loading" aria-label="Loading">
      <span class="skeleton" style="width: 140px; height: 12px" />
      <span class="skeleton" style="width: 70%; height: 26px; margin-top: 14px" />
      <span class="skeleton" style="width: 40%; height: 20px; margin-top: 14px" />
      <span class="skeleton" style="width: 100%; height: 160px; margin-top: 24px" />
    </div>

    <template v-else>
      <div v-if="detail.error.value" class="stale" role="alert">
        <p>
          <strong>Could not refresh, this may be out of date.</strong>
          {{ detail.error.value }}
        </p>
        <button type="button" class="btn btn-sm" :disabled="retrying" @click="retry">Retry</button>
      </div>

      <div class="main">
        <header :id="TICKET_HEADER_ID" ref="header" class="header">
          <nav class="crumbs" aria-label="Breadcrumb">
            <button type="button" class="btn btn-sm back" aria-keyshortcuts="Escape Backspace" @click="leave">
              <X v-if="placed" />
              <ArrowLeft v-else />
              {{ placed ? 'Close' : 'Back' }}
              <span class="keys">
                <kbd>Esc</kbd>
                <kbd aria-label="Delete">⌫</kbd>
              </span>
            </button>
            <template v-if="app && !placed">
              <RouterLink :to="`/a/${app.key}`" class="crumb">
                <AppDot :color="app.color" />
                {{ app.name }}
              </RouterLink>
              <span class="sep">/</span>
            </template>
            <CopyableId :id="ticket.id" />
            <RouterLink v-if="placed" :to="`/t/${ticket.id}`" class="btn btn-sm btn-ghost to-end own-page">
              Open ticket
              <ArrowUpRight />
            </RouterLink>
            <LatestControl v-else ref="latest" :key="ticket.id" :whole="landed" class="to-end" />
          </nav>
          <InlineTitle :title="ticket.title" :save="(title) => save({ title })" :still="placed" />
          <div class="fields">
            <StatusMenu :status="ticket.status" labelled @select="save({ status: $event })" />
            <TypeMenu :type="ticket.type" labelled @select="save({ type: $event })" />
            <PriorityMenu :priority="ticket.priority" labelled @select="save({ priority: $event })" />
            <span class="divider" />
            <TagEditor v-if="app" :tags="ticket.tags" :app="app" @save="save({ tags: $event })" />
          </div>
        </header>

        <div class="body">
          <div ref="lead" class="lead">
            <RequestBanner :ticket="ticket" class="banner" @media="openArtifact" @report="openArtifact" />
            <StatusBanner :ticket="ticket" class="banner" @media="openArtifact" @report="openArtifact" />

            <div ref="content" class="content">
              <ArtifactStrip v-if="artifacts.length" :items="artifacts" @open="openArtifact" />
              <DescriptionBlock
                :ticket-id="ticket.id"
                :body="ticket.body"
                :taken="artifacts.map((item) => item.artifact.name)"
                :save="(body) => save({ body })"
                :attach="attach"
              />
            </div>
          </div>

          <Transition name="landed">
            <section v-if="landed" ref="timeline" class="history">
              <h2 class="timeline-head">
                Timeline
                <span v-if="journalCount" class="num"
                  >{{ journalCount }} {{ journalCount === 1 ? 'entry' : 'entries' }}</span
                >
              </h2>
              <TicketTimeline :key="ticket.id" :ticket="ticket" @media="openArtifact" @report="openArtifact" />
              <Transition :css="false" @enter="unfold" @leave="foldAway">
                <EntryComposer
                  v-if="!awaited || commentDraft"
                  :ticket-id="ticket.id"
                  :submit-label="COMMENT"
                  placeholder="Comment for the agents on this ticket. They read it before resuming."
                  :agent-of="ticket"
                  class="composer"
                  @done="goToEnd"
                />
              </Transition>
            </section>
          </Transition>
        </div>
      </div>

      <div class="side">
        <ContextPanel :ticket="ticket" />
      </div>

      <MediaViewer
        :items="media"
        :current-id="mediaOverlay.value.value"
        @close="mediaOverlay.close()"
        @show="mediaOverlay.open($event)"
      />
      <ReportViewer :report="report" @close="reportOverlay.close()">
        <template v-if="report" #actions>
          <PinToggle :artifact="report" labelled class="btn btn-sm btn-ghost" />
          <RevealInFinder :file="{ artifact: report.id }" labelled class="btn btn-sm btn-ghost" />
        </template>
      </ReportViewer>
    </template>
  </div>
</template>

<style scoped>
.page {
  display: grid;
  grid-template-columns: minmax(0, 820px) minmax(288px, 1fr);
  grid-template-areas:
    'stale stale'
    'main side';
  grid-template-rows: auto 1fr;
  column-gap: var(--s12);
  padding: 0 var(--s10) var(--s12);
}

/* The main column takes its 820 px first, the context panel what is left, from 288 up to 360 px: both depend on
   the window only. The toasts center on this column, not on the page (App.vue). The header sticks across the
   whole column: a grid item would only stick within its own cell. */
.main {
  grid-area: main;
  display: flex;
  flex-direction: column;
  min-width: 0;
  anchor-name: --page;
}

.stale {
  grid-area: stale;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
  max-width: 820px;
  margin-top: var(--s6);
  padding: 8px 8px 8px 14px;
  border: 1px solid color-mix(in srgb, var(--amber) 30%, transparent);
  border-radius: var(--radius-md);
  background: var(--amber-soft);
  color: var(--ink-2);
  font-size: var(--text-sm);
}

.stale strong {
  color: var(--amber);
  font-weight: 600;
}

/* Stays in view while the ticket scrolls, ruled off from what passes under it once stuck.
   Its bottom padding and margin add up to the 24px that parts every block of the page. */
.header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 820px;
  margin-bottom: var(--s2);
  padding: var(--page-top) 0 var(--s4);
  background: var(--canvas);
  container-type: scroll-state;
}

/* A query container cannot style itself: a descendant draws the rule along the header's bottom edge. */
.fields::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 1px;
  background: transparent;
  transition: background-color 0.15s;
}

@container scroll-state(stuck: top) {
  .fields::after {
    background: var(--line);
  }
}

.banner {
  max-width: 820px;
  margin-bottom: var(--s6);
}

/* Its first label, a line of small text, is centered on the header line, with the crumbs. Like the header, it
   carries the page top in its padding and sticks at 0: it rests where it sticks, however short the main column. */
.side {
  grid-area: side;
  align-self: start;
  position: sticky;
  top: 0;
  max-width: 360px;
  padding-top: calc(var(--page-top) + (var(--head-height) - var(--text-xs) * 1.45) / 2);
  container-type: inline-size;
}

/* What the ticket asks and says, then its timeline: one column, unless the ticket is spread. */
.body,
.lead {
  display: contents;
}

.content {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
  max-width: 820px;
  min-width: 0;
}

.crumbs {
  display: flex;
  align-items: center;
  gap: 8px;
  height: var(--head-height);
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

/* Bigger than the crumbs to hit at a glance, it teaches Esc and Delete, which do the same. */
.back {
  margin-right: 6px;
  padding-right: 4px;
}

.keys {
  display: inline-flex;
  gap: 3px;
}

.crumb {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--ink-2);
}

.crumb:hover {
  color: var(--ink);
}

.sep {
  color: var(--ink-4);
}

.to-end {
  margin-left: auto;
}

.fields {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
}

.divider {
  width: 1px;
  height: 18px;
  margin: 0 6px;
  background: var(--line-strong);
}

.history {
  max-width: 820px;
  min-width: 0;
  margin-top: var(--s10);
}

.landed-enter-active {
  transition: opacity 200ms var(--ease-out);
}

.landed-enter-from {
  opacity: 0;
}

.timeline-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: var(--s5);
  font-size: var(--text-xl);
}

.timeline-head .num {
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
}

/* As wide as the comments it posts. */
.composer {
  position: relative;
  max-width: var(--frame-width);
  margin-left: 40px;
}

/* The timeline spine carries on beside the composer, down to its bottom (offsets account for its border). */
.composer::before {
  content: '';
  position: absolute;
  top: -3px;
  bottom: -1px;
  left: -28.5px;
  width: 1px;
  background: var(--line);
}

.loading {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  max-width: 820px;
  padding-top: var(--s4);
}

.missing {
  grid-column: 1 / -1;
  max-width: 640px;
  margin-top: var(--s4);
}

.missing :deep(.btn) {
  display: flex;
  width: fit-content;
}

/* One column, the context panel between the banner and the content: a flex column keeps the header sticky. */
.stacked {
  display: flex;
  flex-direction: column;
}

.stacked .main {
  display: contents;
  anchor-name: none;
}

.stacked .content,
.stacked .history {
  order: 1;
}

.stacked .side {
  align-self: stretch;
  position: static;
  max-width: none;
  padding: var(--s4) 0 var(--s5);
  margin-bottom: var(--s6);
  border-block: 1px solid var(--line);
}

/* Beside the list, the main column still takes its 820 px first, then all the context panel leaves it. */
.wide {
  grid-template-columns: minmax(0, 1fr) clamp(288px, 100% - 820px - var(--s12), 360px);
}

/* Three columns, the whole width: the timeline beside the banner and the description, under one header. */
.spread {
  grid-template-columns: minmax(0, 1fr) max(360px, 22%);
}

.spread .side {
  max-width: none;
}

.spread .body {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: var(--s12);
  align-items: start;
}

/* Each held in view once it ends (heldColumns.ts). */
.spread .lead,
.spread .history {
  position: sticky;
}

/* A banner that grows out of sight must not scroll the timeline: the browser holds the page by the timeline. */
.spread .lead {
  display: block;
  min-width: 0;
  overflow-anchor: none;
}

.spread .history {
  margin-top: 0;
}

:is(.wide, .spread) :is(.stale, .header, .banner, .content, .history) {
  max-width: none;
}

.own-page {
  color: var(--ink-3);
}

.own-page:hover {
  color: var(--ink);
}

@media (max-width: 1000px) {
  .page {
    padding: 0 var(--s6) var(--s10);
  }
}
</style>
