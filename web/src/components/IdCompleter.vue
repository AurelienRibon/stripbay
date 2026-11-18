<script setup lang="ts">
import { ArrowDown, ArrowUp, CornerDownLeft } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { SHOWN_OPTIONS, useIdCompletion } from '../composables/idCompletion';
import { dropSpot } from '../lib/id-completion';
import { CLOSED } from '../lib/meta';
import { characterBox } from '../lib/text-field';
import AppDot from './AppDot.vue';
import StatusIcon from './StatusIcon.vue';
import TicketFacts from './TicketFacts.vue';

// The completions of the ticket id being typed in any text field, mounted once. First the prefixes of the apps
// that start as typed, a short list. Then one panel for the tickets of the app: on the left a few of them at a
// time, newest first, redrawn as the arrows walk past them, on the right what the one walked to is, always at
// the same place, and under both the keys that drive it and how far in the list it is. It opens under what is typed, in the top layer (a manual popover), and never takes the focus
// from the field.
const props = defineProps<{ appKey: string | null }>(); // the app the page is about

const { typing, options, active, first, pick, close } = useIdCompletion(() => props.appKey);
const panel = ref<HTMLDivElement>();

const shown = computed(() => options.value.slice(first.value, first.value + SHOWN_OPTIONS));
const walkedTo = computed(() => options.value[active.value]?.ticket);

// A modal dialog leaves the rest of the page inert: completing a field of a dialog, the panel is inside it.
const host = computed<HTMLElement>(
  (previous) => typing.value?.field.closest('dialog') ?? (typing.value ? document.body : (previous ?? document.body)),
);

watch([typing, options, active], sync, { flush: 'post' });

onMounted(() => {
  window.addEventListener('scroll', place, { capture: true, passive: true });
  window.addEventListener('resize', place);
  document.addEventListener('pointerdown', onPointerDown, true);
});
onBeforeUnmount(() => {
  window.removeEventListener('scroll', place, { capture: true });
  window.removeEventListener('resize', place);
  document.removeEventListener('pointerdown', onPointerDown, true);
});

function sync(): void {
  const element = panel.value;
  if (!element) return;
  const open = element.matches(':popover-open');
  if (!options.value.length) {
    if (open) element.hidePopover();
    return;
  }
  if (!open) element.showPopover();
  place();
}

// Under what is typed, and again when the page or the field scrolls.
function place(): void {
  const element = panel.value;
  const current = typing.value;
  if (!element || !current || !element.matches(':popover-open')) return;
  const spot = dropSpot(
    characterBox(current.field, current.step.start),
    { width: element.offsetWidth, height: element.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
  );
  element.dataset.side = spot.side;
  element.style.top = `${spot.top}px`;
  element.style.left = `${spot.left}px`;
}

// A click in the field moves the caret away from what was being completed.
function onPointerDown(event: PointerEvent): void {
  if (!isInside(event.target)) close();
}

function isInside(target: EventTarget | null): boolean {
  return target instanceof Node && panel.value !== undefined && panel.value.contains(target);
}
</script>

<template>
  <Teleport :to="host">
    <!-- The press that picks an option leaves the focus, and the caret, in the field. -->
    <div
      ref="panel"
      popover="manual"
      :class="['completer', { detailed: walkedTo }]"
      :style="{ '--rows': SHOWN_OPTIONS }"
      @mousedown.prevent
    >
      <div class="options" role="listbox" aria-label="Ticket ids">
        <button
          v-for="(option, index) in shown"
          :key="option.text"
          type="button"
          role="option"
          tabindex="-1"
          :aria-selected="first + index === active"
          :class="[
            'option',
            { active: first + index === active, closed: option.ticket && CLOSED.has(option.ticket.status) },
          ]"
          @mousemove="active = first + index"
          @click="pick(option)"
        >
          <StatusIcon v-if="option.ticket" :status="option.ticket.status" />
          <AppDot v-else :color="option.app.color" />
          <span class="id num">{{ option.text }}</span>
          <span v-if="!option.ticket" class="name">{{ option.app.name }}</span>
        </button>
      </div>
      <template v-if="walkedTo">
        <TicketFacts :brief="walkedTo" class="about" />
        <p class="keys" aria-hidden="true">
          <span class="key">
            <kbd><ArrowUp /></kbd><kbd><ArrowDown /></kbd>navigate
          </span>
          <span class="key">
            <kbd><CornerDownLeft /></kbd>insert
          </span>
          <span class="key"><kbd>esc</kbd>dismiss</span>
          <span class="place num">{{ active + 1 }} / {{ options.length }}</span>
        </p>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.completer {
  --row: 28px;
  --list: calc(var(--rows) * var(--row) + 8px); /* its rows and its padding */
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--ink);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
  transition: opacity 120ms var(--ease-out);
}

.completer:popover-open {
  display: grid;
}

/* The tickets: the list and what the ticket walked to is, side by side, over the keys. Its size never changes,
   so what it says of a ticket stays where the eyes are. */
.completer.detailed {
  grid-template: 'options about' var(--list) 'keys keys' auto / auto 272px;
}

@starting-style {
  .completer:popover-open {
    opacity: 0;
  }
}

.options {
  grid-area: options;
  min-width: 132px;
  padding: 4px;
}

.completer:not(.detailed) .options {
  grid-area: auto;
}

.detailed .options {
  border-right: 1px solid var(--line);
}

.option {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: var(--row);
  padding: 0 10px 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--ink);
  font-size: var(--text-sm);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}

.option.active {
  background: var(--surface-2);
}

.id {
  font-weight: 550;
}

.option.closed .id,
.name {
  color: var(--ink-3);
}

.about {
  grid-area: about;
  align-content: start;
  min-width: 0;
  padding: 9px 12px;
  font-size: var(--text-xs);
  line-height: 1.4;
  overflow: hidden;
}

/* A long title stops after three lines: where the ticket stands, under it, is always in sight. */
.about :deep(.title) {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
}

.keys {
  grid-area: keys;
  display: flex;
  align-items: center;
  gap: 14px;
  margin: 0;
  padding: 6px 10px;
  border-top: 1px solid var(--line);
  background: var(--canvas);
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.key {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

/* Quieter than a key of the page: flat. */
.key kbd {
  border-bottom-width: 1px;
}

.key kbd:last-of-type {
  margin-right: 3px;
}

.place {
  margin-left: auto;
}

.key svg {
  width: 11px;
  height: 11px;
}
</style>
