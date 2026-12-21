<script setup lang="ts">
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Hourglass,
  LoaderCircle,
  Paperclip,
  TriangleAlert,
  Undo2,
} from 'lucide-vue-next';
import { computed, inject, ref } from 'vue';
import { isWaitingStatus } from '../../../src/core/status-rules';
import type { Priority, TicketStatus, TicketSummary } from '../../../src/core/types';
import { lastUpdate } from '../app/groups';
import { PLACED_TICKET } from '../app/place';
import { appsByKey } from '../composables/apps';
import { requestRefresh } from '../composables/live';
import { isLaunching } from '../composables/launches';
import { useRetypedTitle } from '../composables/retype';
import { attempt } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import { useWaiting } from '../composables/waiting';
import { updateTicket } from '../lib/api';
import { CLOSED } from '../lib/meta';
import { ticketPresence } from '../lib/presence';
import { awaitingMerge } from '../lib/prs';
import { absoluteTime, now, startTime } from '../lib/time';
import AgentDot from './AgentDot.vue';
import AppDot from './AppDot.vue';
import ApproveButton from './ApproveButton.vue';
import MergeNote from './MergeNote.vue';
import PrBadge from './PrBadge.vue';
import RaisedHand from './RaisedHand.vue';
import PriorityMenu from './PriorityMenu.vue';
import QuickLaunch from './QuickLaunch.vue';
import RelTime from './RelTime.vue';
import StatusMenu from './StatusMenu.vue';
import RowTags from './RowTags.vue';
import TypeIcon from './TypeIcon.vue';
import WaitingField from './WaitingField.vue';
import WaitingReason from './WaitingReason.vue';

// One dense line per ticket, the title cut with an ellipsis. The whole row opens the ticket; status and
// priority change in place, a ticket in review is approved from here, an agent is launched on one to do or it goes back
// to the backlog (not once its agent starts), and one in the backlog is moved to Todo. A scheduled one says when its
// agent starts. An agent stopped on an API error says so in words, in red: the owner has to step in. So does one
// that made a request and works on, a raised hand in amber.
// A spinner before the title says a language model is rewriting it, then a caret retypes it. Its tags open a
// checklist to add or remove some, so does `t` on the row. `merged`: its merge just finished, it says so a
// moment before it leaves for Closed.
// A ticket in review or blocked is set aside as waiting on someone else from its row (Wait, or `w`): a field opens
// below its title, where what it waits for then shows. Its first line stays as every row's; Take back has it call
// for the owner again.
const props = defineProps<{ ticket: TicketSummary; showApp?: boolean; merged?: boolean }>();

const retyped = useRetypedTitle(() => props.ticket);
// Open beside the list it is in (app/place.ts): its row says so.
const placedTicket = inject(PLACED_TICKET, null);
const placed = computed(() => placedTicket?.value === props.ticket.id);
const presence = computed(() => ticketPresence(props.ticket.status, props.ticket.sessions));
const apiError = computed(() => props.ticket.sessions.find((session) => session.live?.apiError)?.live?.apiError);
const app = computed(() => appsByKey.value.get(props.ticket.app));
// Approved work Stripbay has not merged yet is not over, nor is a ticket whose agent still needs the owner: they
// do not fade out like closed tickets.
const closed = computed(
  () =>
    CLOSED.has(props.ticket.status) &&
    !props.merged &&
    !awaitingMerge(props.ticket, app.value).length &&
    !props.ticket.openRequests,
);
const waits = computed(() => isWaitingStatus(props.ticket.status));
const launching = computed(() => isLaunching(props.ticket));
const { asking, saving, ask, wait, takeBack, cancel } = useWaiting(() => props.ticket);
const requestsHint = computed(() =>
  props.ticket.openRequests === 1
    ? 'Its agent made a request and works on: open the ticket to handle it'
    : `Its agent made ${props.ticket.openRequests} requests and works on: open the ticket to handle them`,
);

// The quick action takes the empty end of the title column; a title that fills it leaves it the time's place.
// Measured as the row is pointed at, when the action shows. Wait always takes the time's place: it stays put from
// one row to the next.
const main = ref<HTMLElement>();
const quick = ref<HTMLElement>();
const tags = ref<InstanceType<typeof RowTags>>();
const roomy = ref(true);
const offersWait = computed(() => waits.value && !props.ticket.waiting);
const inTitle = computed(() => roomy.value && !offersWait.value);

function measure(): void {
  if (main.value && quick.value) roomy.value = hasRoom(main.value, quick.value);
}

async function setStatus(status: TicketStatus): Promise<void> {
  if (await attempt(() => updateTicket(props.ticket.id, { status }))) requestRefresh();
}

async function setPriority(priority: Priority): Promise<void> {
  if (await attempt(() => updateTicket(props.ticket.id, { priority }))) requestRefresh();
}

// Room between the end of the title (or its tags) and the end of the column, for the action and a gap.
function hasRoom(column: HTMLElement, action: HTMLElement): boolean {
  const end = Math.max(...Array.from(column.children, (child) => child.getBoundingClientRect().right));
  return column.getBoundingClientRect().right - end >= action.offsetWidth + 16;
}
</script>

<template>
  <div
    :class="['row', { closed, placed, roomy: inTitle, tall: ticket.waiting || asking }]"
    @pointerenter="measure"
    @focusin="measure"
  >
    <PriorityMenu class="control" :priority="ticket.priority" @select="setPriority" />
    <span class="id callsign">{{ ticket.id }}</span>
    <StatusMenu class="control" :status="ticket.status" @select="setStatus" />
    <TypeIcon :type="ticket.type" class="type" />

    <span ref="main" class="main">
      <Transition name="spinner" type="transition">
        <LoaderCircle v-if="ticket.rewriting" class="rewriting" aria-label="Being rewritten" />
      </Transition>
      <RouterLink
        :to="`/t/${ticket.id}`"
        class="link truncate"
        :aria-label="retyped === null ? undefined : ticket.title"
        :aria-current="placed ? 'true' : undefined"
        data-nav
        @keydown.t.exact.prevent="tags?.open()"
        @keydown.w.exact.prevent="ask"
        >{{ retyped ?? ticket.title }}</RouterLink
      >
      <span v-if="retyped !== null" class="caret" />
      <RowTags v-if="app?.tags.length" ref="tags" :ticket="ticket" :app="app" />
    </span>

    <span class="meta">
      <span v-if="showApp && app" class="app" v-tooltip="app.name"
        ><AppDot :color="app.color" :size="7" />{{ app.name }}</span
      >
      <MergeNote :ticket="ticket" :merged="merged" />
      <PrBadge :prs="ticket.prs" />
      <span v-if="ticket.artifactCount" class="count num" v-tooltip="`${ticket.artifactCount} artifacts`">
        <Paperclip />{{ ticket.artifactCount }}
      </span>
      <span
        v-if="ticket.startAt"
        class="starts"
        v-tooltip="`Its agent starts by itself ${absoluteTime(ticket.startAt)}`"
        ><CalendarClock />{{ startTime(ticket.startAt, now) }}</span
      >
      <span v-if="ticket.openRequests" class="needs" v-tooltip="requestsHint"><RaisedHand />Request</span>
      <span v-if="presence === 'stalled'" class="stalled" v-tooltip="apiError?.message">
        <TriangleAlert />Agent stopped on an error
      </span>
      <AgentDot v-if="presence" :presence="presence" />
      <ApproveButton v-if="ticket.status === 'review'" :ticket="ticket" short class="control" />
    </span>

    <RelTime :at="lastUpdate(ticket)" class="time" />
    <WaitingField
      v-if="asking"
      :reason="ticket.waiting?.reason ?? ''"
      :busy="saving"
      class="below"
      @save="wait"
      @cancel="cancel"
    />
    <WaitingReason v-else-if="ticket.waiting" :reason="ticket.waiting.reason" class="below" @edit="ask" />
    <span
      v-if="ticket.status === 'todo' || ticket.status === 'backlog' || (waits && !asking)"
      ref="quick"
      class="quick"
    >
      <button
        v-if="ticket.waiting"
        type="button"
        class="btn btn-sm"
        v-tooltip="'It calls for you again'"
        @click="takeBack"
      >
        <Undo2 /><span class="label">Take back</span>
      </button>
      <button
        v-else-if="offersWait"
        type="button"
        class="btn btn-sm"
        v-tooltip="'Set it aside: it waits on someone else (w)'"
        @click="ask"
      >
        <Hourglass /><span class="label">Wait</span>
      </button>
      <template v-else-if="ticket.status === 'todo'">
        <Transition name="step-aside">
          <button
            v-if="!launching"
            type="button"
            class="btn btn-sm"
            v-tooltip="'Move it back to Backlog'"
            @click="setStatus('backlog')"
          >
            <ArrowDown /><span class="label">Backlog</span>
          </button>
        </Transition>
        <QuickLaunch :ticket="ticket" />
      </template>
      <button v-else type="button" class="btn btn-sm" v-tooltip="'Move it to Todo'" @click="setStatus('todo')">
        <ArrowUp /><span class="label">Todo</span>
      </button>
    </span>
  </div>
</template>

<style scoped>
.row {
  position: relative;
  display: grid;
  grid-template-columns: 24px 76px 24px 16px minmax(0, 1fr) auto 76px;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 12px 0 8px;
  border-radius: var(--radius-sm);
  transition: background-color 120ms var(--ease-out);
}

.row:hover {
  background: color-mix(in srgb, var(--ink) 4%, transparent);
}

.row.placed {
  background: var(--accent-soft);
}

/* Its first line as every row's, what it waits for on the line below, from the start of the title. */
.tall {
  grid-template-rows: 40px 1fr;
  row-gap: 0;
  height: var(--waiting-row-height);
}

.below {
  grid-area: 2 / 5 / 3 / 7;
  align-self: start;
  justify-self: start;
}

.below.field {
  grid-column-end: 8;
  justify-self: stretch;
}

.row:has(.link:focus-visible) {
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 55%, transparent);
}

.control {
  position: relative;
  z-index: 1;
}

.id {
  color: var(--ink-3);
  font-weight: 500;
}

.main {
  grid-area: 1 / 5;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

/* A long line is hard to read: the title stops after about 90 characters, earlier when the row is narrow. */
.link {
  max-width: 76ch;
  color: var(--ink);
  font-weight: 500;
}

/* Above the stretched link, like the menus of the row. */
.main :deep(.menu-trigger) {
  position: relative;
  z-index: 1;
  flex: none;
}

.row:is(:hover, :focus-within) > .main :deep(.tag-ghost) {
  opacity: 1;
}

.rewriting {
  flex: none;
  width: 13px;
  height: 13px;
  color: var(--accent);
  animation: spin 900ms linear infinite;
}

/* The spinner grows and shrinks with its gap: the title slides over rather than jumps. */
.spinner-enter-active,
.spinner-leave-active {
  transition-property: width, margin-right, opacity, scale;
  transition-duration: 260ms;
  transition-timing-function: var(--ease-out);
}

.spinner-enter-from,
.spinner-leave-to {
  width: 0;
  margin-right: -6px;
  opacity: 0;
  scale: 0.3;
}

/* Right against the last letter, over the gap of the row. */
.caret {
  flex: none;
  width: 2px;
  height: 15px;
  margin-left: -5px;
  border-radius: 1px;
  background: var(--accent);
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.link:focus-visible {
  outline: none;
}

/* Stretched link: the whole row is clickable, menus sit above it. */
.link::after {
  content: '';
  position: absolute;
  inset: 0;
}

.closed .link,
.closed .id {
  color: var(--ink-3);
}

.meta {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.app {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.count {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.count svg {
  width: 13px;
  height: 13px;
}

.starts {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--blue);
  font-size: var(--text-sm);
  font-weight: 500;
  white-space: nowrap;
}

.starts svg {
  width: 13px;
  height: 13px;
}

.needs,
.stalled {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--red);
  font-size: var(--text-sm);
  font-weight: 500;
  white-space: nowrap;
}

.needs {
  color: var(--amber);
  font-weight: 600;
}

.needs .raised-hand,
.stalled svg {
  flex: none;
  width: 13px;
  height: 13px;
}

.time {
  color: var(--ink-3);
  font-size: var(--text-sm);
  text-align: right;
  transition: opacity 120ms var(--ease-out);
}

/* The quick action shows while the row is pointed at: launch an agent on a ticket to do or send it back to the
   backlog, move one of the backlog to Todo. It sits at the end of the title column, over the time when the title
   leaves no room there. Wait always sits over the time. */
.quick {
  position: absolute;
  inset: 0 12px auto auto;
  height: 40px;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 6px;
  opacity: 0;
  transition: opacity 120ms var(--ease-out);
}

.row:is(:hover, :focus-within) .quick,
.quick:has(.open, .launching) {
  opacity: 1;
}

.roomy .quick {
  position: relative;
  inset: auto;
  grid-area: 1 / 5;
  justify-self: end;
}

/* Backlog fades out as an agent starts: Launching… stays alone, in place at the end of the row. */
.step-aside-enter-active,
.step-aside-leave-active {
  transition: opacity 160ms var(--ease-out);
}

.step-aside-enter-from,
.step-aside-leave-to {
  opacity: 0;
}

/* Child combinators: the list around the rows is a `.row` too. */
.row:not(.roomy):is(:hover, :focus-within):has(> .quick) > .time,
.row:not(.roomy):has(> .quick :is(.open, .launching)) > .time {
  opacity: 0;
}

@container (max-width: 820px) {
  .row {
    grid-template-columns: 24px 76px 24px 16px minmax(0, 1fr) auto 64px;
  }

  /* The shorter time leaves room for the icon of the quick action only. */
  .quick :deep(.label) {
    display: none;
  }
}
</style>
