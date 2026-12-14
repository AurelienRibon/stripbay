<script setup lang="ts">
import { ArrowUpRight } from 'lucide-vue-next';
import { computed, nextTick, ref } from 'vue';
import { useContentGlide } from '../app/motion';
import PriorityIcon from '../components/PriorityIcon.vue';
import RelTime from '../components/RelTime.vue';
import StateMessage from '../components/StateMessage.vue';
import { appsByKey } from '../composables/apps';
import { pageData } from '../composables/resource';
import { fetchTicket } from '../lib/api';
import { injectNonBreakingSpaces } from '../lib/format';
import { clockTime } from '../lib/time';
import SheetBody from './SheetBody.vue';
import { handWay } from './state';
import StripGlyph from './StripGlyph.vue';
import { stripMode, stripSince, type Strip } from './strips';

// The sheet of the strip in hand, beside the rack and joined to the strip (sheetBeside.ts places it). Its head is
// the one of the strip, larger: the id on the color of the app, the title, why it is there and since when, and the
// way to the ticket. Under it, what there is to read and to do (SheetBody.vue). It is as tall as what it says, and
// glides to it whenever that grows or shrinks: what loads into it, what unfolds, the next strip.
// From one strip to the next, it turns: what it said leaves the way the hand went along the rack, what it says
// comes in from the other side.
const props = defineProps<{ strip: Strip | null }>();

const ticket = computed(() => props.strip?.ticket ?? null);
const app = computed(() => (ticket.value ? appsByKey.value.get(ticket.value.app) : undefined));
const loaded = details.use(() => (props.strip && props.strip.group !== 'call' ? props.strip.ticket.id : null));
const detail = computed(() => {
  if (props.strip?.group === 'call') return props.strip.ticket;
  return loaded.data.value?.id === ticket.value?.id ? (loaded.data.value ?? null) : null;
});
const sheet = ref<HTMLElement>();
const content = ref<HTMLElement>();
let turning = false; // what it said is on its way out
let toWrite = false; // the box of the strip it turns to takes the focus once there

useContentGlide(
  () => sheet.value,
  () => content.value,
);

// The owner opened a strip: the box to answer it takes the focus, the page left where it is.
async function write(): Promise<void> {
  await nextTick();
  if (turning) toWrite = true;
  else focusBox();
}

function focusBox(): void {
  content.value?.querySelector('textarea')?.focus({ preventScroll: true });
}

function leave(): void {
  turning = true;
}

function arrive(): void {
  turning = false;
  if (toWrite) focusBox();
  toWrite = false;
}

defineExpose({ write });
</script>

<script lang="ts">
// The whole ticket of a strip that came without it. Nothing to load for a call, whose ticket came with it.
const details = pageData((id: string | null) => (id ? fetchTicket(id) : Promise.resolve(null)));
</script>

<template>
  <section ref="sheet" class="sheet" data-strip-sheet aria-label="The strip in hand" :style="{ '--way': handWay }">
    <div ref="content" class="said" data-strip-said>
      <Transition name="turn" mode="out-in" @before-leave="leave" @enter="arrive">
        <div v-if="strip && ticket" :key="strip.key">
          <header class="head" :style="{ '--app': app?.color }">
            <RouterLink :to="`/t/${ticket.id}`" class="ident">
              <span class="callsign">{{ ticket.id }}</span>
              <span class="app truncate">{{ app?.name ?? ticket.app }}</span>
            </RouterLink>
            <div class="what">
              <h2 class="title">
                {{ injectNonBreakingSpaces(ticket.title) }}
                <PriorityIcon v-if="ticket.priority === 'urgent'" priority="urgent" />
              </h2>
              <p class="state">
                <span :class="['mode', `tone-${stripMode(strip).tone}`]">
                  <StripGlyph :strip="strip" />
                  {{ stripMode(strip).label }}
                </span>
                <span v-if="strip.group === 'done'" class="num">closed at {{ clockTime(stripSince(strip)) }}</span>
                <RelTime v-else :at="stripSince(strip)" />
              </p>
            </div>
            <RouterLink :to="`/t/${ticket.id}`" class="open">
              Open ticket
              <ArrowUpRight aria-hidden="true" />
            </RouterLink>
          </header>

          <Transition name="fill">
            <div v-if="detail">
              <SheetBody :strip="strip" :ticket="detail" />
            </div>
            <StateMessage v-else-if="loaded.error.value" title="Could not load" tone="error" class="state-message">
              {{ loaded.error.value }}
            </StateMessage>
            <div v-else class="skeleton waiting" />
          </Transition>
        </div>
        <p v-else class="nothing">
          No strip in hand. What waits on you, what your agents work on and what was closed today come up in the rack.
        </p>
      </Transition>
    </div>
  </section>
</template>

<style scoped>
.sheet {
  min-width: 0;
  border: 2px solid var(--hand-line);
  border-radius: 11px;
  background: var(--surface);
  box-shadow: var(--shadow-md);
}

/* Gliding to another height, it cuts what does not fit yet. */
.sheet.resizing {
  overflow: clip;
}

/* What it says holds the margins of what is in it: it is as tall as the sheet once glided. */
.said {
  display: flow-root;
}

/* From one strip to the next: out quick, the way the hand went (--way: 1 down the rack, -1 up), then in. */
.turn-leave-active {
  transition:
    opacity 90ms ease-in,
    translate 90ms ease-in;
}

.turn-enter-active {
  transition:
    opacity 220ms var(--ease-out),
    translate 260ms var(--ease-out);
}

.turn-leave-to {
  opacity: 0;
  translate: 0 calc(var(--way) * -6px);
}

.turn-enter-from {
  opacity: 0;
  translate: 0 calc(var(--way) * 12px);
}

/* What a strip holds arrives after its head, when it had to be loaded: it takes the place of what waited for it. */
.fill-leave-active {
  display: none;
}

.fill-enter-active {
  transition: opacity 220ms var(--ease-out);
}

.fill-enter-from {
  opacity: 0;
}

.head {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 0 var(--s4);
  align-items: start;
  padding: 18px var(--s5) var(--s4);
  border-bottom: 1px solid var(--line);
}

/* The head of the strip, larger: its id, and the name of its app under it. */
.ident {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-width: 160px;
  padding: 7px 11px 8px;
  border: 1px solid color-mix(in srgb, var(--app, var(--ink-4)) 22%, var(--line));
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--app, var(--ink-4)) 11%, transparent);
  color: var(--ink);
}

.ident:hover .callsign {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.ident .callsign {
  font-size: var(--text-md);
  font-weight: 600;
}

.app {
  color: var(--ink-2);
  font-size: var(--text-xs);
  font-weight: 550;
}

.title {
  font-size: var(--text-xl);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.01em;
  text-wrap: pretty;
}

.title .priority-icon {
  margin-left: 4px;
  vertical-align: -1px;
}

.state {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0 0;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

.mode {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--tone);
  font-weight: 550;
}

.open {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  color: var(--ink-3);
  font-size: var(--text-sm);
  font-weight: 500;
  white-space: nowrap;
}

.open:hover {
  color: var(--ink);
}

.open svg {
  width: 14px;
  height: 14px;
}

.state-message,
.waiting {
  margin: var(--s4) var(--s5) var(--s5);
}

.waiting {
  height: 160px;
  border-radius: var(--radius-sm);
}

.nothing {
  max-width: 52ch;
  margin: 0;
  padding: var(--s8) var(--s5);
  color: var(--ink-3);
  text-wrap: pretty;
}

@media (max-width: 760px) {
  .head {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .open {
    display: none;
  }
}
</style>
