<script setup lang="ts">
import { RefreshCw } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { UpdateStatus } from '../../../src/core/types';
import { REPO_URL } from '../../../src/desktop/product';
import BrandMark from '../components/BrandMark.vue';
import RelTime from '../components/RelTime.vue';
import { useResource } from '../composables/resource';
import { checkingUpdates, checkUpdates, updateStatus } from '../composables/updates';
import { fetchAbout } from '../lib/api';
import { appBridge } from '../lib/app-bridge';
import OpenAtLogin from './OpenAtLogin.vue';
import SettingsCard from './SettingsCard.vue';
import SettingsSection from './SettingsSection.vue';
import SidebarColor from './SidebarColor.vue';

// Which Stripbay runs, with the repo on GitHub, then its options: its color, opening at login, and the check for updates, done
// the way this install updates. Following main, the server checks origin/main and the card shows the outcome. Sparkle
// runs in Stripbay.app: its window asks the app, a browser cannot reach it and says where to find it. Nothing to check
// when nothing updates it.
const about = useResource(fetchAbout);
const bridge = appBridge();
const toldWhere = ref(false); // Sparkle was asked for from a browser

const info = computed(() => about.data.value);
const built = computed(() => (info.value ? `Build ${info.value.build} · ${info.value.commit ?? 'from sources'}` : ''));
const git = computed(() => (info.value?.updates === 'git' ? (updateStatus.data.value ?? null) : null));
const trouble = computed(() => {
  const update = git.value;
  if (update?.state === 'blocked') return { tone: 'tone-amber', message: update.message };
  if (update?.state === 'failed') return { tone: 'tone-red', message: update.message };
  return null;
});

function check(): void {
  if (info.value?.updates === 'git') void checkUpdates();
  else if (bridge) bridge.postMessage('checkForUpdates');
  else toldWhere.value = true;
}

const UPDATED_BY = { git: 'Follows main.', sparkle: 'Stripbay.app updates itself with Sparkle.', none: 'Off.' };
const STATES: Record<UpdateStatus['state'], { label: string; on: boolean }> = {
  current: { label: 'Up to date', on: true },
  updating: { label: 'Updating…', on: false },
  blocked: { label: 'Update blocked', on: false },
  failed: { label: 'Update failed', on: false },
};
</script>

<template>
  <SettingsCard :title="info ? `Stripbay ${info.version}` : 'Stripbay'" :state="git ? STATES[git.state] : undefined">
    <template #icon><BrandMark /></template>
    <template #intro>
      <span v-if="!info" class="skeleton line" />
      <template v-else>
        {{ built }}, open source on <a :href="REPO_URL" target="_blank" rel="noopener">GitHub</a>.
      </template>
    </template>

    <SidebarColor />

    <OpenAtLogin />

    <SettingsSection title="Updates">
      <template #description>
        <template v-if="git?.checkedAt">Follows main, checked <RelTime :at="git.checkedAt" />.</template>
        <template v-else-if="info">{{ UPDATED_BY[info.updates ?? 'none'] }}</template>
      </template>
      <template v-if="info?.updates" #control>
        <button type="button" class="btn btn-sm" :disabled="checkingUpdates" @click="check">
          <RefreshCw :class="{ turning: checkingUpdates }" />
          {{ checkingUpdates ? 'Checking…' : 'Check for updates' }}
        </button>
      </template>

      <div v-if="trouble" :class="['notice', trouble.tone]" role="status">
        Stripbay stays on the previous version: {{ trouble.message }}.
      </div>
      <div v-else-if="git?.state === 'updating'" class="notice tone-blue" role="status">
        Stripbay installs the latest version of main, and restarts on it if it has to.
      </div>
      <div v-else-if="toldWhere" class="notice tone-blue" role="status">
        <strong>Check from the menu bar.</strong>
        A browser cannot reach Sparkle: click Stripbay's icon in the menu bar, then Check for Updates…
      </div>
    </SettingsSection>
  </SettingsCard>
</template>

<style scoped>
.line {
  display: inline-block;
  width: 16rem;
  height: 1em;
  border-radius: var(--radius-xs);
  vertical-align: middle;
}

.notice {
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, var(--tone) 22%, transparent);
  border-radius: var(--radius-sm);
  background: var(--tone-soft);
  color: var(--ink-2);
  font-size: var(--text-sm);
  line-height: 1.45;
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

.notice strong {
  color: var(--tone);
  font-weight: 600;
}

a {
  color: var(--accent);
}

.turning {
  animation: turn 0.9s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(360deg);
  }
}
</style>
