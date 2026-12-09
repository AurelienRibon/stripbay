<script setup lang="ts">
import { ExternalLink, Github, RefreshCw } from 'lucide-vue-next';
import { computed, ref } from 'vue';
import type { UpdateStatus } from '../../../src/core/types';
import { REPO_URL } from '../../../src/desktop/product';
import BrandMark from '../components/BrandMark.vue';
import RelTime from '../components/RelTime.vue';
import { useResource } from '../composables/resource';
import { checkingUpdates, checkUpdates, updateStatus } from '../composables/updates';
import { fetchAbout } from '../lib/api';
import { appBridge } from '../lib/app-bridge';
import SettingsCard from './SettingsCard.vue';

// Which Stripbay runs, and its check for updates, done the way this install updates. Following main, the server
// checks origin/main and the card shows the outcome. Sparkle runs in Stripbay.app: its window asks the app, a browser
// cannot reach it and says where to find it. Nothing to check when nothing updates it.
const about = useResource(fetchAbout);
const bridge = appBridge();
const toldWhere = ref(false); // Sparkle was asked for from a browser

const info = computed(() => about.data.value);
const facts = computed(() => {
  const about = info.value;
  return about ? [`Build ${about.build}`, about.commit ?? 'from sources', UPDATED_BY[about.updates ?? 'none']] : [];
});
const git = computed(() => (info.value?.updates === 'git' ? (updateStatus.data.value ?? null) : null));
const trouble = computed(() => {
  const update = git.value;
  if (update?.state === 'blocked') return { title: 'Update blocked', tone: 'tone-amber', message: update.message };
  if (update?.state === 'failed') return { title: 'Update failed', tone: 'tone-red', message: update.message };
  return null;
});

function check(): void {
  if (info.value?.updates === 'git') void checkUpdates();
  else if (bridge) bridge.postMessage('checkForUpdates');
  else toldWhere.value = true;
}

const UPDATED_BY = { git: 'follows main', sparkle: 'updates with Sparkle', none: 'updates off' };
const STATES: Record<UpdateStatus['state'], { label: string; on: boolean }> = {
  current: { label: 'Up to date', on: true },
  updating: { label: 'Updating', on: false },
  blocked: { label: 'Update blocked', on: false },
  failed: { label: 'Update failed', on: false },
};
const REPO_NAME = REPO_URL.replace(/^https:\/\//, '');
</script>

<template>
  <SettingsCard :title="info ? `Stripbay ${info.version}` : 'Stripbay'" :state="git ? STATES[git.state] : undefined">
    <template #icon><BrandMark /></template>
    <template #intro>
      <span v-if="!info" class="skeleton line" />
      <template v-else>
        {{ facts.join(' · ') }}<template v-if="git?.checkedAt">, checked <RelTime :at="git.checkedAt" /></template>
      </template>
    </template>
    <template v-if="info?.updates" #action>
      <button type="button" class="btn btn-sm" :disabled="checkingUpdates" @click="check">
        <RefreshCw :class="{ turning: checkingUpdates }" />
        {{ checkingUpdates ? 'Checking…' : 'Check for updates' }}
      </button>
    </template>

    <div v-if="trouble" :class="['notice', trouble.tone]" role="status">
      <strong>{{ trouble.title }}</strong>
      Stripbay stays on the previous version: {{ trouble.message }}.
    </div>
    <div v-else-if="git?.state === 'updating'" class="notice tone-blue" role="status">
      <strong>Updating to the latest version…</strong>
      Stripbay restarts on it if it has to.
    </div>
    <div v-else-if="toldWhere" class="notice tone-blue" role="status">
      <strong>Check from the menu bar.</strong>
      A browser cannot reach Sparkle: click Stripbay's icon in the menu bar, then Check for Updates…
    </div>

    <div class="repo">
      <Github class="repo-icon" />
      <div class="repo-text">
        <span class="repo-name">{{ REPO_NAME }}</span>
        <span class="repo-pitch">Open source: the code, its releases and its issues.</span>
      </div>
      <a class="btn btn-sm" :href="REPO_URL" target="_blank" rel="noopener">
        Open
        <ExternalLink />
      </a>
    </div>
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
}

.notice strong {
  color: var(--tone);
  font-weight: 600;
}

/* The line of the repo, across the whole box under a line, as the parts of the other boxes. */
.repo {
  display: flex;
  align-items: center;
  gap: var(--s3);
  margin-inline: calc(-1 * var(--s6));
  padding: var(--s5) var(--s6) 0;
  border-top: 1px solid var(--line);
}

.repo-icon {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--ink-2);
}

.repo-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.repo-name {
  font-weight: 600;
}

.repo-pitch {
  color: var(--ink-3);
  font-size: var(--text-sm);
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
