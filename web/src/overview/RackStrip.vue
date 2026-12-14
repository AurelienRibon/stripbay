<script setup lang="ts">
import { computed } from 'vue';
import PriorityIcon from '../components/PriorityIcon.vue';
import { appsByKey } from '../composables/apps';
import { vTooltip } from '../composables/tooltip';
import { absoluteTime, age, clockTime, now } from '../lib/time';
import { inHand, pickStrip } from './state';
import StripGlyph from './StripGlyph.vue';
import { stripMode, stripSince, type Strip } from './strips';

// A ticket as a strip of the rack, on one line: its id at the head, on the color of its app, why it is there as a
// glyph, its title, and since when (the time it was closed at, for one done). In hand, it is drawn joined to the
// sheet by the layer under the strips (liquid.ts). j and k walk the strips, and the one that takes the focus is
// picked. A click opens it: picked, and its sheet ready to write in. `flying`: drawn on its way from one place of
// the rack to another, above it, where nothing picks it.
const props = defineProps<{ strip: Strip; flying?: boolean }>();
const emit = defineEmits<{ open: [] }>();

const ticket = computed(() => props.strip.ticket);
const app = computed(() => appsByKey.value.get(ticket.value.app));
const since = computed(() => stripSince(props.strip));
const held = computed(() => inHand.value === props.strip.key);

function open(): void {
  pickStrip(props.strip);
  emit('open');
}
</script>

<template>
  <button
    type="button"
    class="strip"
    :data-nav="flying ? undefined : ''"
    :data-strip="strip.key"
    :data-strip-id="strip.id"
    :aria-current="held"
    :aria-label="`${stripMode(strip).label}, ${ticket.id}: ${ticket.title}`"
    :tabindex="held && !flying ? 0 : -1"
    :style="{ '--app': app?.color }"
    @focus="pickStrip(strip)"
    @click="open"
  >
    <span class="head callsign">{{ ticket.id }}</span>
    <StripGlyph :strip="strip" />
    <span class="subject">
      <span class="title truncate">{{ ticket.title }}</span>
      <PriorityIcon v-if="ticket.priority === 'urgent'" priority="urgent" />
    </span>
    <span class="since num" v-tooltip="absoluteTime(since)">
      {{ strip.group === 'done' ? clockTime(since) : age(since, now) }}
    </span>
  </button>
</template>

<style scoped>
.strip {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: 88px 30px minmax(0, 1fr) auto;
  align-items: center;
  width: 100%;
  height: var(--strip-height);
  padding: 0;
  border: 1px solid var(--strip-line);
  border-radius: var(--radius-sm);
  background: var(--strip-rest);
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.strip:hover {
  background: var(--strip);
}

.strip:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

/* In hand, the layer under the strips draws it: it shows through. On a narrow page, where the sheet is not beside
   the rack, it is not drawn: it takes the colors of the sheet by itself. */
.strip[aria-current='true'] {
  border-color: var(--hand-line);
  background: var(--surface);
  cursor: default;
}

/* The focus picks a strip: in hand, its outline already says where the focus is. */
.strip[aria-current='true']:focus-visible {
  outline: none;
}

.strip[data-liquid] {
  border-color: transparent;
  background: none;
}

.head {
  display: flex;
  align-items: center;
  align-self: stretch;
  padding: 0 10px;
  border-right: 1px solid color-mix(in srgb, var(--app, var(--ink-4)) 22%, var(--line));
  border-radius: 5px 0 0 5px;
  background: color-mix(in srgb, var(--app, var(--ink-4)) 11%, transparent);
  font-weight: 600;
  white-space: nowrap;
}

.subject {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding-left: 2px;
}

.title {
  font-weight: 600;
}

.priority-icon {
  flex: none;
}

.since {
  padding: 0 12px 0 10px;
  color: var(--ink-3);
  font-family: var(--font-mono);
  font-size: 0.6875rem;
  white-space: nowrap;
}
</style>
