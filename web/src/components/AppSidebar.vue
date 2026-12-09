<script setup lang="ts">
import { Bot, LayoutGrid, Mic, Pencil, Plus, ScrollText, Settings, TriangleAlert } from 'lucide-vue-next';
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import {
  appOfTicketId,
  apps,
  needsYouCount,
  openCount,
  reviewCount,
  stuckCount,
  waitingCount,
} from '../composables/apps';
import { anthropicKeyMissing } from '../composables/anthropic';
import { machineCall, type SettingsCall } from '../composables/doctor';
import { connected } from '../composables/live';
import { useNewTicket } from '../composables/newTicket';
import { useOverlay } from '../composables/overlay';
import { noAppShown, visibleApps } from '../composables/privacy';
import { vTooltip } from '../composables/tooltip';
import { voiceReady } from '../composables/voice';
import AppDot from './AppDot.vue';
import BrandMark from './BrandMark.vue';
import ClaudeUsage from './ClaudeUsage.vue';
import PrivateToggle from './PrivateToggle.vue';
import RaisedHand from './RaisedHand.vue';
import SearchBox from './SearchBox.vue';
import ThemeSwitch from './ThemeSwitch.vue';
import UpdateNotice from './UpdateNotice.vue';

const route = useRoute();
// A problem of the machine first: it may stop Stripbay, a missing key only leaves new tickets as typed.
const settingsCall = computed(
  (): SettingsCall | null =>
    machineCall.value ??
    (anthropicKeyMissing.value ? { tone: 'amber', line: 'Add an Anthropic key: Sonnet rewrites new tickets' } : null),
);
const newTicket = useNewTicket();
const newApp = useOverlay('new-app');
const editApp = useOverlay('edit-app');

const totalNeedsYou = computed(() => visibleApps.value.reduce((sum, app) => sum + needsYouCount(app), 0));
const currentApp = computed(() => (route.name === 'app' ? String(route.params.appKey) : null));
// The app lit in the list: the one shown, or the one of the ticket shown.
const litApp = computed(() =>
  route.name === 'ticket' ? appOfTicketId(String(route.params.ticketId))?.key : currentApp.value,
);
</script>

<template>
  <aside class="sidebar">
    <div class="scroll">
      <div class="brand">
        <BrandMark class="mark" />
        <span>Stripbay</span>
      </div>

      <SearchBox />
      <div class="new-group">
        <button type="button" class="new" @click="newTicket.type(currentApp)">
          <Plus />
          <span>New ticket</span>
          <kbd>C</kbd>
        </button>
        <button v-if="voiceReady" type="button" class="new" @click="newTicket.dictate(currentApp)">
          <Mic />
          <span>Dictate ticket</span>
          <kbd>D</kbd>
        </button>
      </div>

      <nav class="nav" aria-label="Main">
        <RouterLink to="/" class="item" exact-active-class="active">
          <LayoutGrid class="item-icon" />
          <span class="item-name">Overview</span>
          <span v-if="totalNeedsYou" class="attention num" v-tooltip="`${totalNeedsYou} need you`">{{
            totalNeedsYou
          }}</span>
        </RouterLink>
        <RouterLink to="/agents" class="item" active-class="active">
          <Bot class="item-icon" />
          <span class="item-name">Agents</span>
        </RouterLink>
        <RouterLink to="/journal" class="item" active-class="active">
          <ScrollText class="item-icon" />
          <span class="item-name">Journal</span>
        </RouterLink>
        <RouterLink
          to="/settings"
          :class="['item', settingsCall && ['calling', `tone-${settingsCall.tone}`]]"
          active-class="active"
        >
          <Settings class="item-icon" />
          <span class="item-name">Settings</span>
          <TriangleAlert v-if="settingsCall" class="warning" v-tooltip="settingsCall.line" />
        </RouterLink>

        <h2 class="group">
          Apps
          <button type="button" class="group-add" v-tooltip="'New app'" aria-label="New app" @click="newApp.open()">
            <Plus />
          </button>
        </h2>
        <template v-if="apps.loading.value">
          <div v-for="n in 4" :key="n" class="item">
            <span class="skeleton" :style="{ width: `${50 + n * 9}%`, height: '10px' }" />
          </div>
        </template>
        <p v-else-if="noAppShown" class="hint">No apps yet.</p>
        <div v-for="app in visibleApps" :key="app.key" class="app-row">
          <RouterLink :to="`/a/${app.key}`" class="item" :class="{ active: app.key === litApp }" v-tooltip="app.name">
            <AppDot :color="app.color" :size="16" :working="app.working" class="item-icon" />
            <span class="item-name truncate">{{ app.name }}</span>
            <span v-if="app.counts.doing" class="marker doing" v-tooltip="`${app.counts.doing} in progress`" />
            <span v-if="stuckCount(app)" class="marker" v-tooltip="`${stuckCount(app)} need you`" />
            <span
              v-if="reviewCount(app)"
              class="marker finished"
              v-tooltip="`${reviewCount(app)} finished, to review`"
            />
            <span
              v-if="waitingCount(app)"
              class="marker waiting"
              v-tooltip="`${waitingCount(app)} waiting on others`"
            />
            <RaisedHand
              v-if="app.requests"
              class="hand"
              v-tooltip="`${app.requests} ${app.requests === 1 ? 'request' : 'requests'} waiting on you`"
            />
            <span class="count num">{{ openCount(app) || '' }}</span>
          </RouterLink>
          <button
            type="button"
            class="app-edit"
            v-tooltip="'Edit app'"
            :aria-label="`Edit ${app.name}`"
            @click="editApp.open(app.key)"
          >
            <Pencil />
          </button>
        </div>
      </nav>

      <div class="bottom">
        <ClaudeUsage />
        <UpdateNotice />
        <footer class="foot">
          <ThemeSwitch />
          <PrivateToggle />
          <span v-if="!connected" class="offline" v-tooltip="'Live updates paused, reconnecting'">Offline</span>
        </footer>
      </div>
    </div>
  </aside>
</template>

<style scoped>
/* The bay: the brand color in the light theme, a dark tint of it in the dark one. The inks, the lines and the warm
   tones are restated for that ground, for everything the sidebar holds. */
.sidebar {
  --chrome: light-dark(var(--brand), oklch(0.185 0.025 95));
  --line: light-dark(oklch(0.82 0.13 95), oklch(0.26 0.03 95));
  --ink-2: light-dark(oklch(0.3 0.05 90), oklch(0.82 0.03 95));
  --ink-3: light-dark(oklch(0.4 0.07 90), oklch(0.68 0.04 95));
  --amber: light-dark(oklch(0.43 0.11 55), #f2a950);
  --red: light-dark(oklch(0.43 0.16 30), #ff8b74);
  position: sticky;
  top: 0;
  height: 100vh;
  border-right: 1px solid var(--line);
  background: var(--chrome);
}

/* Wider than the sidebar by --strip-out, over the margin of the page: the item of the page shown sticks out of the
   bay without being clipped. */
.scroll {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  height: 100%;
  margin-right: calc(-1 * var(--strip-out));
  padding: var(--page-top) calc(var(--s3) + var(--strip-out)) var(--s3) var(--s3);
  overflow-y: auto;
  scrollbar-width: none;
}

/* Out of the page transitions: the page moves, not the sidebar. */
:root[data-page-transition] .sidebar {
  view-transition-name: sidebar;
}

.brand {
  display: flex;
  align-items: center;
  gap: 7px;
  height: var(--head-height);
  padding: 0 4px;
  margin-bottom: var(--s1);
  font-size: var(--text-lg);
  font-weight: var(--title-weight);
  letter-spacing: var(--title-tracking);
}

/* In the light theme its bay is the sidebar itself: the strips line up with the icons of the items. */
.mark {
  width: 24px;
  height: 24px;
}

.new-group {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.new {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink-2);
  font-weight: 500;
  cursor: pointer;
}

.new:hover {
  background: color-mix(in srgb, var(--ink) 6%, transparent);
  color: var(--ink);
}

.new svg {
  width: 16px;
  height: 16px;
}

.new span {
  flex: 1;
  text-align: left;
}

.nav {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin-top: var(--s2);
}

.group {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: var(--s5) 4px var(--s1) 8px;
  color: var(--ink-3);
  font-size: var(--text-xs);
  font-weight: 500;
}

.group-add {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-xs);
  background: none;
  color: var(--ink-3);
  cursor: pointer;
}

.group-add:hover {
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  color: var(--ink);
}

.group-add svg {
  width: 14px;
  height: 14px;
}

.item {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 32px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  color: var(--ink-2);
  font-weight: 500;
  transition: background-color 150ms var(--ease-out);
}

.item:hover,
.app-row:hover > .item:not(.active) {
  background: color-mix(in srgb, var(--ink) 5%, transparent);
  color: var(--ink);
}

/* The page shown: its strip is pulled out of the bay, over the edge of the page. What it holds stays in line with
   the other items. */
.item.active {
  margin-right: calc(-1 * (var(--s3) + var(--strip-out)));
  padding-right: calc(8px + var(--s3) + var(--strip-out));
  background: var(--surface);
  color: var(--ink);
  box-shadow:
    0 0 0 1px var(--line),
    var(--shadow-md);
}

.item-icon {
  width: 16px;
  height: 16px;
}

/* Settings while something calls for the owner: a problem of the machine, a missing key. */
.item.calling {
  color: var(--tone);
}

.warning {
  width: 14px;
  height: 14px;
}

.item-name {
  flex: 1;
}

.count {
  min-width: 20px;
  color: var(--ink-3);
  font-size: var(--text-sm);
  text-align: right;
  transition: opacity 120ms var(--ease-out);
}

/* An app of the list: its link, and its Edit app button, shown in place of the count while the row is
   hovered or the button focused. */
.app-row {
  position: relative;
}

.app-edit {
  position: absolute;
  top: 50%;
  right: 6px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-xs);
  background: none;
  color: var(--ink-3);
  cursor: pointer;
  opacity: 0;
  translate: 0 -50%;
  transition: opacity 120ms var(--ease-out);
}

.app-row:hover .app-edit,
.app-edit:focus-visible {
  opacity: 1;
}

.app-row:hover .count,
.app-row:has(.app-edit:focus-visible) .count {
  opacity: 0;
}

.app-edit:hover {
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  color: var(--ink);
}

.app-edit svg {
  width: 14px;
  height: 14px;
}

.marker {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--amber);
}

.marker.doing {
  background: var(--green);
}

.marker.finished {
  background: var(--violet);
}

.marker.waiting {
  background: var(--teal);
}

.hand {
  width: 14px;
  height: 14px;
  color: var(--amber);
}

.attention {
  min-width: 20px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--amber-soft);
  color: var(--amber);
  font-size: var(--text-xs);
  font-weight: 600;
  text-align: center;
}

.hint {
  padding: 4px 8px;
  color: var(--ink-3);
  font-size: var(--text-sm);
  line-height: 1.5;
}

/* The bottom of the sidebar: the Claude usage, the notice when there is one, then the footer. */
.bottom {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  margin-top: auto;
  padding-top: var(--s5);
}

.foot {
  display: flex;
  align-items: center;
  gap: var(--s2);
  padding-top: var(--s3);
}

.offline {
  margin-left: auto;
  color: var(--amber);
  font-size: var(--text-xs);
  font-weight: 500;
}
</style>
