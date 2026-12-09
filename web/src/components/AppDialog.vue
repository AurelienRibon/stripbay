<script setup lang="ts">
import { X } from 'lucide-vue-next';
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { retagApp } from '../../../src/core/tag-rules';
import { APP_COLORS, leastUsedColor } from '../../../src/core/palette';
import type { AppWithCounts, TagEdit } from '../../../src/core/types';
import { apps } from '../composables/apps';
import { requestRefresh } from '../composables/live';
import { useOverlay } from '../composables/overlay';
import { hidePrivate, noAppShown, visibleAppsByKey } from '../composables/privacy';
import { vTooltip } from '../composables/tooltip';
import { createApp, updateApp } from '../lib/api';
import AppTagsField from './AppTagsField.vue';
import ModalDialog from './ModalDialog.vue';

// Creates an app (`?new-app=1`) or edits one (`?edit-app=<key>`). A new prefix renames the app's tickets, a tag
// renamed or removed follows on them: removing one that tickets carry asks first.
const createOverlay = useOverlay('new-app');
const editOverlay = useOverlay('edit-app');
const route = useRoute();
const router = useRouter();

const editing = computed(() =>
  editOverlay.value.value ? visibleAppsByKey.value.get(editOverlay.value.value) : undefined,
);
const creating = computed(() => createOverlay.value.value !== null);
const open = computed(() => creating.value || editing.value !== undefined);

const name = ref('');
const prefixInput = ref<string | null>(null);
const colorInput = ref<string | null>(null);
const paths = ref('');
const isPrivate = ref(false);
const manualMerge = ref(false);
const tags = ref<TagEdit[]>([]);
const agentInstructions = ref('');
const tab = ref<'general' | 'agents'>('general');
const confirmingRemoval = ref(false);
const firstApp = ref(false); // creating the first app: the form says what an app is
const saving = ref(false);
const error = ref('');
const nameField = ref<HTMLInputElement>();

// Derived from the name until edited by hand, when creating.
const prefix = computed({
  get: () => prefixInput.value ?? prefixOf(name.value),
  set: (value) => (prefixInput.value = value),
});

// The palette color the other apps use least until picked by hand, when creating: right once the apps load.
const color = computed({
  get: () =>
    colorInput.value ??
    leastUsedColor(
      APP_COLORS,
      (apps.data.value ?? []).map((app) => app.color),
    ),
  set: (value) => (colorInput.value = value),
});

// The key follows the prefix. An app keeps the key it has while its prefix stays, even one that differs.
const key = computed(() => {
  const app = editing.value;
  const next = plainPrefix(prefix.value);
  return app && next === app.prefix ? app.key : next.toLowerCase();
});
const keyChanges = computed(() => editing.value !== undefined && key.value !== editing.value.key);

// Ticket ids change with the prefix: the user sees which before saving.
const renamedIds = computed(() => {
  const app = editing.value;
  const next = plainPrefix(prefix.value);
  if (!app || !next || next === app.prefix || !hasTickets(app)) return null;
  return { from: app.prefix, to: next };
});

// The tags removed that tickets carry, with how many carry each.
const removedInUse = computed(() => {
  const app = editing.value;
  if (!app) return [];
  const { removed } = retagApp(app.tags, tags.value);
  return [...removed].flatMap((name) => (app.tagCounts[name] ? [{ name, tickets: app.tagCounts[name] }] : []));
});
watch(removedInUse, () => (confirmingRemoval.value = false));

// What the form holds a draft for: "new", or the key of the app being edited. Reopening the same
// target keeps the draft (closed by Esc or a stray click), another one starts from its values.
const target = computed(() => (creating.value ? 'new' : (editing.value?.key ?? null)));
let draftFor: string | null = null;

watch(
  target,
  (value) => {
    if (value === null) return;
    if (value !== draftFor) reset();
    draftFor = value;
    firstApp.value = value === 'new' && noAppShown.value;
    error.value = '';
    void nextTick(() => nameField.value?.focus());
  },
  { immediate: true },
);

function reset(): void {
  const app = editing.value;
  tab.value = 'general';
  name.value = app?.name ?? '';
  prefixInput.value = app?.prefix ?? null;
  colorInput.value = app?.color ?? null;
  paths.value = app?.paths.join('\n') ?? '';
  isPrivate.value = app?.private ?? false;
  manualMerge.value = app?.manualMerge ?? false;
  tags.value = app?.tags.map((tag) => ({ name: tag.name, from: tag.name })) ?? [];
  agentInstructions.value = app?.agentInstructions ?? '';
}

function close(): void {
  if (creating.value) createOverlay.close();
  else editOverlay.close();
}

async function submit(): Promise<void> {
  if (saving.value) return;
  if (removedInUse.value.length && !confirmingRemoval.value) {
    confirmingRemoval.value = true;
    return;
  }
  saving.value = true;
  error.value = '';
  const fields = {
    name: name.value,
    color: color.value,
    paths: paths.value
      .split('\n')
      .map((path) => path.trim())
      .filter(Boolean),
    private: isPrivate.value,
    manualMerge: manualMerge.value,
    agentInstructions: agentInstructions.value,
  };
  try {
    const app = editing.value;
    const saved = app
      ? await updateApp(app.key, { ...fields, key: key.value, prefix: prefix.value, tags: tags.value })
      : await createApp({ ...fields, key: key.value, prefix: prefix.value, tags: tags.value.map((tag) => tag.name) });
    draftFor = null;
    requestRefresh();
    // The page of an app follows its new key, which closes the dialog too.
    if (app && route.name === 'app' && route.params.appKey === app.key) await router.replace(`/a/${saved.key}`);
    else if (app) close();
    // A private app created while they are hidden has no page to land on.
    else await router.push(isPrivate.value && hidePrivate.value ? '/' : `/a/${saved.key}`);
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure);
  } finally {
    saving.value = false;
  }
}

// "Saving takes health off 3 tickets and live off 1 ticket."
function removalNote(removed: { name: string; tickets: number }[]): string {
  const items = removed.map(({ name, tickets }) => `${name} off ${tickets} ${tickets === 1 ? 'ticket' : 'tickets'}`);
  const list = items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? '');
  return `Saving takes ${list}.`;
}

function hasTickets(app: AppWithCounts): boolean {
  return Object.values(app.counts).some((count) => count > 0);
}
</script>

<script lang="ts">
const PLACEHOLDER = [
  'Run bun run check before each commit.',
  'Never touch the billing tables.',
  'You may deploy to staging with bun run deploy:staging.',
].join('\n');

// What the server keeps of a prefix: "storm " gives STORM.
function plainPrefix(value: string): string {
  return value.trim().toUpperCase();
}

// The first word, in capitals: "Storm mobile" gives STORM.
function prefixOf(name: string): string {
  const word = plain(name).split(/\s+/).find(Boolean) ?? '';
  return word
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^[0-9]+/, '')
    .slice(0, 8);
}

// Without accents: "Écran" gives "Ecran".
function plain(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '');
}
</script>

<template>
  <ModalDialog :open="open" :label="editing ? `Edit ${editing.name}` : 'New app'" size="small" @close="close">
    <form class="form" data-no-ticket-ids @submit.prevent="submit">
      <header class="head">
        <h2>{{ editing ? `Edit ${editing.name}` : 'New app' }}</h2>
        <button type="button" class="btn btn-ghost btn-sm btn-icon" aria-label="Close" @click="close">
          <X />
        </button>
      </header>

      <p v-if="firstApp" class="intro">
        An app is a project you work on: its tickets, and the folder of its code, where its agents work.
      </p>

      <div class="segmented tabs" role="group" aria-label="Settings shown">
        <button type="button" :aria-pressed="tab === 'general'" @click="tab = 'general'">General</button>
        <button type="button" :aria-pressed="tab === 'agents'" @click="tab = 'agents'">Agents</button>
      </div>

      <div class="panels">
        <div :class="['panel', { away: tab !== 'general' }]" :inert="tab !== 'general'">
          <label class="row">
            <span class="label">Name</span>
            <input ref="nameField" v-model="name" class="field" placeholder="Storm" />
          </label>

          <label class="row">
            <span class="label">Ticket prefix</span>
            <input v-model="prefix" class="field mono" placeholder="STORM" />
            <template v-if="key">
              <span v-if="renamedIds" class="hint">
                Tickets become <code>{{ renamedIds.to }}-1</code>, <code>{{ renamedIds.to }}-2</code>…, their
                <code>{{ renamedIds.from }}</code> ids keep working.
              </span>
              <span v-else class="hint">
                Tickets are named <code>{{ plainPrefix(prefix) }}-1</code>, <code>{{ plainPrefix(prefix) }}-2</code>…
              </span>
              <span class="hint">
                {{ keyChanges ? 'Its key becomes' : 'Its key is' }} <code>{{ key }}</code>, the app's name in the CLI
                and in its page address: <code>stripbay list {{ key }}</code
                >, <code>/a/{{ key }}</code
                >.
              </span>
            </template>
          </label>

          <div class="row">
            <span class="label">Color</span>
            <div class="colors" role="radiogroup" aria-label="Color">
              <button
                v-for="value in APP_COLORS"
                :key="value"
                type="button"
                role="radio"
                :aria-checked="color === value"
                :aria-label="value"
                :class="['swatch', { selected: color === value }]"
                :style="{ '--swatch': value }"
                @click="color = value"
              />
              <input v-model="color" type="color" class="custom" aria-label="Custom color" v-tooltip="'Custom color'" />
            </div>
          </div>

          <label class="row">
            <span class="label">Directories</span>
            <textarea v-model="paths" class="field mono paths" rows="2" placeholder="~/Dev/storm" />
            <span class="hint">One per line. Agents working inside them file tickets to this app.</span>
          </label>

          <div class="row">
            <span class="label">Tags</span>
            <AppTagsField v-model="tags" :current="editing?.tags ?? []" />
            <span class="hint">The only tags its tickets can carry. Type over one to rename it on its tickets.</span>
          </div>

          <label class="check">
            <input v-model="isPrivate" type="checkbox" />
            <span class="label">Private</span>
            <span class="hint">Hidden when private apps are hidden.</span>
          </label>

          <label class="check">
            <input v-model="manualMerge" type="checkbox" />
            <span class="label">Merge by hand</span>
            <span class="hint">You merge on GitHub, Stripbay never does.</span>
          </label>
        </div>

        <div :class="['panel', { away: tab !== 'agents' }]" :inert="tab !== 'agents'">
          <label class="row grow">
            <span class="label">Instructions</span>
            <textarea v-model="agentInstructions" class="field instructions" rows="6" :placeholder="PLACEHOLDER" />
            <span class="hint">
              Every agent reads them with the tickets of this app, launched by Stripbay or started in a terminal: a
              CLAUDE.md that stays out of the repository. What they allow, auto mode allows too in the agents Stripbay
              launches, from their next launch.
            </span>
          </label>
        </div>
      </div>

      <footer class="foot">
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <p v-else-if="confirmingRemoval" class="warning" role="alert">
          {{ removalNote(removedInUse) }}
        </p>
        <button type="button" class="btn btn-ghost" @click="close">Cancel</button>
        <button type="submit" :class="['btn', 'btn-primary', { 'btn-danger': confirmingRemoval }]" :disabled="saving">
          {{ confirmingRemoval ? 'Remove and save' : editing ? 'Save' : 'Create app' }}
        </button>
      </footer>
    </form>
  </ModalDialog>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  padding: var(--s5) var(--s6) var(--s6);
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.head h2 {
  font-size: var(--text-xl);
}

.intro {
  margin-top: calc(-1 * var(--s2));
  color: var(--ink-2);
}

.tabs {
  align-self: flex-start;
}

/* Both panels share one cell: the dialog keeps the height of the taller one, whichever shows. */
.panels {
  display: grid;
}

.panel {
  display: flex;
  flex-direction: column;
  grid-area: 1 / 1;
  gap: var(--s4);
}

.panel.away {
  visibility: hidden;
}

/* The instructions take the height the general settings leave. */
.grow,
.grow textarea {
  flex: 1;
}

.instructions {
  font-size: var(--text-sm);
}

.row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.label {
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 500;
}

.hint code {
  color: var(--ink-2);
}

.field.mono {
  font-size: var(--text-sm);
}

.paths {
  min-height: 0;
}

.hint {
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.check {
  display: flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  cursor: pointer;
}

.check .label {
  white-space: nowrap;
}

.check input {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--accent);
}

.colors {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.swatch {
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--swatch);
  cursor: pointer;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 12%, transparent);
}

.swatch.selected {
  box-shadow:
    0 0 0 2px var(--surface),
    0 0 0 4px var(--swatch);
}

.custom {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px dashed var(--line-strong);
  border-radius: 50%;
  background: none;
  cursor: pointer;
}

.custom::-webkit-color-swatch-wrapper {
  padding: 3px;
}

.custom::-webkit-color-swatch {
  border: 0;
  border-radius: 50%;
}

.foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--s2);
  margin-top: var(--s1);
}

.error,
.warning {
  flex: 1;
  color: var(--red);
  font-size: var(--text-sm);
}

.warning {
  color: var(--ink-2);
}
</style>
