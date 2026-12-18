<script setup lang="ts">
import { CircleAlert, CircleArrowDown, RefreshCw } from 'lucide-vue-next';
import { computed } from 'vue';
import { RELEASES_URL } from '../../../src/desktop/product';
import { growIn, shrinkOut } from '../app/motion';
import { vTooltip } from '../composables/tooltip';
import { newVersion, updateStatus } from '../composables/updates';
import { reloadNow, reloadPending } from '../composables/version';
import { appBridge } from '../lib/app-bridge';

// What the sidebar says of Stripbay's own version, one notice at a time. Following its main branch, nothing shows
// while that works: only an update it cannot apply (the main checkout is in the way, or the new version does not
// build), and a new build of the UI waiting for the owner to reload. Updated by Sparkle, a version out that is newer
// than this one: in Stripbay.app's window a click brings Sparkle's window, with what is new and its Install button.
// A browser cannot reach Sparkle, the menu bar can.
type Shown =
  | { kind: 'reload' }
  | { kind: 'trouble'; title: string; tone: string; message: string }
  | { kind: 'release'; version: string };

const bridge = appBridge();

const shown = computed((): Shown | null => {
  if (reloadPending.value) return { kind: 'reload' };
  const update = updateStatus.data.value;
  if (update?.state === 'blocked') return trouble('Update blocked', 'tone-amber', update.message);
  if (update?.state === 'failed') return trouble('Update failed', 'tone-red', update.message);
  const release = newVersion.data.value;
  return release ? { kind: 'release', version: release.version } : null;
});

function install(): void {
  bridge?.postMessage('checkForUpdates');
}

function trouble(title: string, tone: string, message: string): Shown {
  return { kind: 'trouble', title, tone, message };
}
</script>

<template>
  <Transition :css="false" @enter="growIn" @leave="shrinkOut">
    <div v-if="shown" :key="shown.kind" class="slot">
      <button
        v-if="shown.kind === 'reload'"
        type="button"
        class="notice action-notice tone-blue"
        v-tooltip="'Reload the page to get the new version'"
        @click="reloadNow"
      >
        <RefreshCw />
        <span class="title">New version</span>
        <span class="action">Reload</span>
      </button>
      <div v-else-if="shown.kind === 'trouble'" :class="['notice', shown.tone]" role="status">
        <CircleAlert />
        <span class="title">{{ shown.title }}</span>
        <span class="message">Stripbay stays on the previous version: {{ shown.message }}.</span>
      </div>
      <button
        v-else-if="bridge"
        type="button"
        class="notice action-notice tone-blue"
        v-tooltip="'See what is new and install it'"
        @click="install"
      >
        <CircleArrowDown />
        <span class="title">Stripbay {{ shown.version }}</span>
        <span class="action">Install</span>
      </button>
      <div v-else class="notice tone-blue" role="status">
        <CircleArrowDown />
        <span class="title">Stripbay {{ shown.version }}</span>
        <a class="action" :href="`${RELEASES_URL}/tag/v${shown.version}`" target="_blank" rel="noopener">What's new</a>
        <span class="message">To install it, click Stripbay's icon in the menu bar.</span>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
/* It brings along its gap in the column of the sidebar's bottom (AppSidebar.vue): coming from nothing or going, it
   moves what is above by its whole height, gap included, and nothing jumps. */
.slot {
  display: flow-root;
  margin-top: calc(-1 * var(--s2));
}

.slot.resizing {
  overflow: hidden;
}

.notice {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  align-items: center;
  gap: 2px 8px;
  width: 100%;
  margin-top: var(--s2);
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--tone) 22%, transparent);
  border-radius: var(--radius-sm);
  background: var(--tone-soft);
  font-size: var(--text-sm);
  text-align: left;
}

.notice svg {
  width: 14px;
  height: 14px;
  color: var(--tone);
}

.title {
  color: var(--tone);
  font-weight: 600;
}

.message {
  grid-column: 1 / -1;
  color: var(--ink-2);
  font-size: var(--text-xs);
  line-height: 1.45;
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

.action-notice {
  cursor: pointer;
}

.action {
  color: var(--tone);
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
