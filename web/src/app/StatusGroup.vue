<script setup lang="ts">
import { CalendarClock, ChevronRight, Ellipsis, GitMerge, Hourglass } from 'lucide-vue-next';
import { computed } from 'vue';
import type { TicketSummary } from '../../../src/core/types';
import RaisedHand from '../components/RaisedHand.vue';
import StatusIcon from '../components/StatusIcon.vue';
import TicketRow from '../components/TicketRow.vue';
import { PAGE } from './glide';
import { GROUP_BY_KEY, type GroupKey } from './groups';
import { growIn, shrinkOut } from './motion';
import RollingCount from './RollingCount.vue';
import type { Beat, SceneGroup } from './scene';

// A titled block of rows, drawn as the list moves (scene.ts): landing places and gaps grow and shrink, the
// count ticks as rows land and leave, the icon rings in the color of what landed. Folded, the header takes in
// the rows that go into it; past its page, a Show more button below the rows does.
const props = defineProps<{
  group: SceneGroup<GroupKey>;
  ticketOf: (id: string) => TicketSummary | undefined;
  foldable: boolean;
  open: boolean;
  note?: string; // what needs the owner in the group, in red
  calls?: number; // the open requests of its tickets' agents: a raised hand, in amber
}>();
const emit = defineEmits<{ toggle: []; more: [] }>();

const meta = computed(() => GROUP_BY_KEY[props.group.key]);
const slots = computed(() => props.group.slots.map((slot) => ({ slot, ticket: props.ticketOf(slot.id) })));

function toggle(): void {
  if (props.foldable) emit('toggle');
}
</script>

<script lang="ts">
// Two identical animations: switching from one to the other replays it on an element still animating.
function beatClass(name: string, beat: Beat | null): string[] {
  return beat ? [`${name}-${beat.round % 2}`, `tone-${beat.tone}`] : [];
}
</script>

<template>
  <section class="group" :data-group="group.key">
    <component
      :is="foldable ? 'button' : 'h2'"
      :type="foldable ? 'button' : undefined"
      :class="['head', { toggle: foldable }]"
      :aria-expanded="foldable ? open : undefined"
      data-head
      @click="toggle"
    >
      <span :class="['halo', group.aim && ['aim', `tone-${group.aim}`], ...beatClass('glow', group.glow)]" data-pill />
      <ChevronRight v-if="foldable" :class="['chevron', { open }]" />
      <span :class="['icon', ...beatClass('ping', group.ping)]">
        <GitMerge v-if="meta.icon === 'merging'" class="merging tone-violet" />
        <Hourglass v-else-if="meta.icon === 'waiting'" class="waiting tone-teal" />
        <CalendarClock v-else-if="meta.icon === 'scheduled'" class="scheduled tone-blue" />
        <StatusIcon v-else :status="meta.icon" />
      </span>
      <span class="label">{{ meta.label }}</span>
      <RollingCount :value="group.count" :class="['count', ...beatClass('bump', group.bump)]" />
      <span v-if="note" class="note">{{ note }}</span>
      <span v-if="calls" class="calls"><RaisedHand />{{ calls }} {{ calls === 1 ? 'request' : 'requests' }}</span>
    </component>
    <TransitionGroup tag="div" class="rows" name="slot" @enter="growIn" @leave="shrinkOut">
      <div
        v-for="{ slot, ticket } in slots"
        :key="slot.key"
        :data-slot="slot.key"
        :class="[
          'slot',
          slot.kind,
          slot.tint && `tone-${slot.tint.tone}`,
          { tinted: slot.kind === 'row' && slot.tint, fading: slot.fading, hidden: slot.hidden },
        ]"
        :style="{ '--hold': `${slot.hold}ms` }"
      >
        <TicketRow v-if="slot.kind === 'row' && ticket" :ticket="ticket" :merged="slot.merged" />
      </div>
    </TransitionGroup>
    <Transition :css="false" @enter="growIn" @leave="shrinkOut">
      <div v-if="group.more" class="foot">
        <button type="button" class="more" data-more @click="emit('more')">
          <span :class="['halo', ...beatClass('glow', group.moreGlow)]" data-pill />
          <Ellipsis class="dots" />
          Show {{ Math.min(PAGE, group.more) }} more
          <span v-if="group.more > PAGE" class="of">of {{ group.more }}</span>
        </button>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
/* The space after a section is its own: a section growing in or shrinking out brings it or takes it away. */
.group {
  display: flow-root;
}

.group::after {
  content: '';
  display: block;
  height: var(--s6);
}

.resizing {
  overflow: hidden;
}

.head {
  position: relative;
  isolation: isolate;
  display: flex;
  width: fit-content;
  align-items: center;
  gap: 8px;
  height: 30px;
  margin: 0 0 2px;
  padding: 0 8px 0 13px;
  border: 0;
  background: none;
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--ink);
}

.toggle {
  padding-left: 0;
  border-radius: var(--radius-sm);
  cursor: pointer;
  color: var(--ink-2);
}

.toggle:hover {
  color: var(--ink);
}

.chevron {
  width: 14px;
  height: 14px;
  margin: 0 -1px 0 0;
  color: var(--ink-3);
  transition: transform 150ms var(--ease-out);
}

.chevron.open {
  transform: rotate(90deg);
}

.count {
  color: var(--ink-3);
  font-weight: 500;
}

.note {
  color: var(--red);
  font-size: var(--text-xs);
  font-weight: 500;
}

.calls {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--amber);
  font-size: var(--text-xs);
  font-weight: 600;
}

.calls .raised-hand {
  width: 12px;
  height: 12px;
}

.merging,
.waiting,
.scheduled {
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--tone);
}

.rows {
  display: flex;
  flex-direction: column;
}

/* The dots sit in the column of the priority icons, the words line up with the ticket ids. */
.more {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  margin: 2px 0 0;
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--ink-2);
  cursor: pointer;
}

.more:hover {
  color: var(--ink);
}

.dots {
  width: 24px;
  height: 16px;
  color: var(--ink-3);
}

.of {
  color: var(--ink-3);
}

.slot {
  position: relative;
  border-radius: var(--radius-sm);
  transition:
    opacity 320ms var(--ease-out),
    translate 320ms var(--ease-out);
}

/* A new row waits for its place to open, then fades in. */
.slot.hidden {
  opacity: 0;
  translate: 0 -6px;
}

.pad,
.hole,
.trail {
  height: 40px;
}

/* Its rows tell what they wait for on a line of their own. */
[data-group='waiting'] :is(.pad, .hole, .trail) {
  height: var(--waiting-row-height);
}

/* Where a row in flight lands, in the color of its group; then the place it left, until it closes. */
.pad::before,
.trail::before {
  content: '';
  position: absolute;
  inset: 3px 0;
  border-radius: var(--radius-sm);
  pointer-events: none;
  animation: appear 200ms ease-out;
}

.pad::before {
  border: 1.5px dashed color-mix(in srgb, var(--tone) 55%, transparent);
  background: color-mix(in srgb, var(--tone-soft) 65%, transparent);
}

.trail::before {
  border: 1.5px dashed var(--line-strong);
}

/* A row that moved wears the color of where it went, holds it so the eye finds it, then lets it fade. The color
   lies on a layer of its own, behind the row, that only fades: the row is not painted again meanwhile. */
.tinted {
  isolation: isolate;
}

.tinted::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--tone-soft);
  box-shadow: inset 3px 0 0 var(--tone);
  pointer-events: none;
}

.tinted.fading::after {
  animation: tint-out 2400ms ease-in var(--hold) forwards;
}

@keyframes tint-out {
  to {
    opacity: 0;
  }
}

@keyframes appear {
  from {
    opacity: 0;
  }
}

/* The folded header's own landing place: dashed while a row heads for it, a glow once it took it in. The Show
   more button glows the same. */
.halo {
  position: absolute;
  inset: 0 -10px 0 -6px;
  z-index: -1;
  border-radius: 8px;
  opacity: 0;
  pointer-events: none;
  background: var(--tone-soft);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tone) 30%, transparent);
}

.halo.aim {
  opacity: 1;
  background: transparent;
  box-shadow: none;
  border: 1.5px dashed color-mix(in srgb, var(--tone) 55%, transparent);
  animation: appear 240ms ease-out;
}

.glow-0 {
  animation: glow-0 1.9s ease-out forwards;
}

.glow-1 {
  animation: glow-1 1.9s ease-out forwards;
}

@keyframes glow-0 {
  0%,
  30% {
    opacity: 1;
  }
}

@keyframes glow-1 {
  0%,
  30% {
    opacity: 1;
  }
}

.bump-0 {
  animation: bump-0 820ms var(--ease-out);
}

.bump-1 {
  animation: bump-1 820ms var(--ease-out);
}

@keyframes bump-0 {
  0%,
  70% {
    color: var(--tone);
  }
  30% {
    transform: scale(1.45);
    font-weight: 700;
  }
}

@keyframes bump-1 {
  0%,
  70% {
    color: var(--tone);
  }
  30% {
    transform: scale(1.45);
    font-weight: 700;
  }
}

/* A ring spreads from the icon of the group a row just landed in, in the color it came with. */
.icon {
  position: relative;
  display: inline-flex;
}

.icon::after {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: 50%;
  border: 1.5px solid var(--tone, var(--accent));
  opacity: 0;
  pointer-events: none;
}

.ping-0 > :first-child {
  animation: ping-bump-0 1.2s var(--ease-out);
}

.ping-1 > :first-child {
  animation: ping-bump-1 1.2s var(--ease-out);
}

.ping-0::after {
  animation: ping-ring-0 1.2s var(--ease-out);
}

.ping-1::after {
  animation: ping-ring-1 1.2s var(--ease-out);
}

@keyframes ping-bump-0 {
  20% {
    transform: scale(1.35);
  }
}

@keyframes ping-bump-1 {
  20% {
    transform: scale(1.35);
  }
}

@keyframes ping-ring-0 {
  from {
    opacity: 0.9;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(2.8);
  }
}

@keyframes ping-ring-1 {
  from {
    opacity: 0.9;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(2.8);
  }
}
</style>
