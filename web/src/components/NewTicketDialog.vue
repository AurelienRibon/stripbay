<script setup lang="ts">
import { ArrowRightToLine } from 'lucide-vue-next';
import { computed, nextTick, ref, watch } from 'vue';
import type { TicketDetail } from '../../../src/core/types';
import { KEYS, keyTip } from '../composables/keyTip';
import { takeDictateOnOpen } from '../composables/newTicket';
import { useOverlay } from '../composables/overlay';
import { visibleApps, visibleAppsByKey } from '../composables/privacy';
import { showTicketToast } from '../composables/toast';
import { vTooltip } from '../composables/tooltip';
import AppDot from './AppDot.vue';
import ModalDialog from './ModalDialog.vue';
import QuickAdd from './QuickAdd.vue';

// The quick add bar in a popup, from anywhere: opened with `?new=1` or `?new=<appKey>` (the C shortcut,
// the sidebar button), recording right away when opened to dictate (D). Adding the ticket closes it, and its toast
// opens it. What was typed survives Esc or a stray click, and so does what was said: closing it stops the recording.
// Text and files stay put when the app changes: the usual slip is noticing the wrong app once all is typed and pasted.
const SWITCH_TIP = keyTip([
  { keys: [KEYS.tab], action: 'Next app' },
  { keys: [KEYS.shift, KEYS.tab], action: 'Previous app' },
]);

const overlay = useOverlay('new');
const open = computed(() => overlay.value.value !== null);
const chosenApp = ref<string | null>(null);
const quickAdd = ref<InstanceType<typeof QuickAdd>>();

// The app picked, else the app of `?new=<key>`, else the first one: always an app on screen. Closed, it keeps the
// last one: a dictation still being written down lands in the draft it was spoken for.
const app = computed<string>((previous) => (open.value || previous === undefined ? appOnScreen() : previous));

watch(
  open,
  (isOpen) => {
    if (!isOpen) return quickAdd.value?.stopDictation();
    const dictate = takeDictateOnOpen();
    void nextTick(() => (dictate ? quickAdd.value?.dictate() : quickAdd.value?.focus()));
  },
  { immediate: true },
);

// Back to the field once the app is picked: Enter adds the ticket rather than pressing the app again.
function pick(key: string): void {
  chosenApp.value = key;
  quickAdd.value?.focus();
}

// Tab and Shift+Tab step through the apps from anywhere in the dialog, the text field included.
function onTab(event: KeyboardEvent): void {
  const apps = visibleApps.value;
  if (apps.length < 2 || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  const step = event.shiftKey ? -1 : 1;
  const index = apps.findIndex((candidate) => candidate.key === app.value);
  const next = apps[(index + step + apps.length) % apps.length];
  if (next) pick(next.key);
}

function onCreated(ticket: TicketDetail): void {
  chosenApp.value = null;
  overlay.close();
  showTicketToast(ticket.id, ticket.pendingAgent ? 'added, its agent starts once rewritten' : 'added');
}

function appOnScreen(): string {
  return (
    [chosenApp.value, overlay.value.value].find((key) => key !== null && visibleAppsByKey.value.has(key)) ??
    visibleApps.value[0]?.key ??
    ''
  );
}
</script>

<template>
  <ModalDialog :open="open" label="New ticket" keep @close="overlay.close()">
    <div class="new" @keydown.tab="onTab">
      <p v-if="!visibleApps.length" class="notice">
        Register an app first: <code>stripbay app add &lt;key&gt; --name &lt;Name&gt; --prefix &lt;P&gt;</code>
      </p>
      <div class="apps" role="radiogroup" aria-label="App" aria-keyshortcuts="Tab Shift+Tab">
        <button
          v-for="candidate in visibleApps"
          :key="candidate.key"
          type="button"
          role="radio"
          :aria-checked="app === candidate.key"
          :class="['app', { selected: app === candidate.key }]"
          @click="pick(candidate.key)"
        >
          <AppDot :color="candidate.color" />
          {{ candidate.name }}
        </button>
        <kbd v-if="visibleApps.length > 1" class="switch-hint" v-tooltip="SWITCH_TIP" aria-hidden="true">
          <ArrowRightToLine />
        </kbd>
      </div>
      <QuickAdd v-if="app" ref="quickAdd" :app-key="app" draft-scope="new-ticket" stacked @created="onCreated" />
    </div>
  </ModalDialog>
</template>

<style scoped>
.new {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s4);
}

.apps {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.switch-hint {
  align-self: center;
  margin-left: 2px;
}

.switch-hint svg {
  width: 12px;
  height: 12px;
}

.app {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  padding: 0 11px 0 9px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}

.app:hover {
  border-color: var(--line-strong);
}

.app.selected {
  border-color: var(--ink);
  background: color-mix(in srgb, var(--ink) 7%, var(--surface));
  color: var(--ink);
  box-shadow: inset 0 0 0 1px var(--ink);
}

.notice {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--amber-soft);
  color: var(--amber);
  font-size: var(--text-sm);
}
</style>
