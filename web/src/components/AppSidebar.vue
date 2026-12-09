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
import { darkSidebar } from '../composables/tint';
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
// The item of the page shown belongs to the page: it takes its theme back, whatever the sidebar is.
const SHOWN = 'active scheme-page';
</script>

<template>
  <aside :class="['sidebar', { 'scheme-dark': darkSidebar }]">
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
        <RouterLink to="/" class="item" :exact-active-class="SHOWN">
          <span class="strip scheme-page" />
          <LayoutGrid class="item-icon" />
          <span class="item-name">Overview</span>
          <span v-if="totalNeedsYou" class="attention num" v-tooltip="`${totalNeedsYou} need you`">{{
            totalNeedsYou
          }}</span>
        </RouterLink>
        <RouterLink to="/agents" class="item" :active-class="SHOWN">
          <span class="strip scheme-page" />
          <Bot class="item-icon" />
          <span class="item-name">Agents</span>
        </RouterLink>
        <RouterLink to="/journal" class="item" :active-class="SHOWN">
          <span class="strip scheme-page" />
          <ScrollText class="item-icon" />
          <span class="item-name">Journal</span>
        </RouterLink>
        <RouterLink
          to="/settings"
          :class="['item', settingsCall && ['calling', `tone-${settingsCall.tone}`]]"
          :active-class="SHOWN"
        >
          <span class="strip scheme-page" />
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
          <RouterLink :to="`/a/${app.key}`" class="item" :class="{ [SHOWN]: app.key === litApp }" v-tooltip="app.name">
            <span class="strip scheme-page" />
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
/* The bay, on the ground the tint gives it. On a dark tint it holds the dark theme (.scheme-dark), on a light one the
   theme of the page. Its inks, its lines and its surfaces are mixed from its ink and its ground, and the warm tones
   deepened on a light ground, where the ones of the page would fade. */
.sidebar {
  --bleed: 12px;
  --ink-2: color-mix(in oklab, var(--ink) 82%, var(--chrome));
  --ink-3: color-mix(in oklab, var(--ink) 64%, var(--chrome));
  --ink-4: color-mix(in oklab, var(--ink) 42%, var(--chrome));
  --line: color-mix(in oklab, var(--ink) 14%, var(--chrome));
  --line-strong: color-mix(in oklab, var(--ink) 26%, var(--chrome));
  --surface: light-dark(#ffffff, color-mix(in oklab, #ffffff 9%, var(--chrome)));
  --surface-2: color-mix(in oklab, var(--ink) 7%, var(--chrome));
  --amber: light-dark(color-mix(in oklab, #a8530a 70%, #141718), #f2a950);
  --amber-soft: light-dark(
    color-mix(in oklab, #ffffff 55%, var(--chrome)),
    color-mix(in oklab, var(--ink) 12%, var(--chrome))
  );
  --red: light-dark(color-mix(in oklab, #bf3520 75%, #141718), #ff8b74);
  position: sticky;
  top: 0;
  height: 100vh;
  border-right: 1px solid var(--line);
  background: var(--chrome);
}

/* Wider than the sidebar, over the margin of the page: the item of the page shown sticks out of the bay by
   --strip-out, and --bleed more leaves room for its overshoot and its shadow. */
.scroll {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  height: 100%;
  margin-right: calc(-1 * (var(--strip-out) + var(--bleed)));
  padding: var(--page-top) calc(var(--s3) + var(--strip-out) + var(--bleed)) var(--s3) var(--s3);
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

/* The inks of an item shift as its strip passes under them: at once onto a strip unrolling, once it has rolled
   back off them. Under the pointer, at once. */
.item {
  --ink-shift: 80ms linear 130ms;
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 32px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  color: var(--ink-2);
  font-weight: 500;
  transition:
    color var(--ink-shift),
    background-color 150ms var(--ease-out);
}

.item:not(.active):hover,
.app-row:hover > .item:not(.active) {
  --ink-shift: 0s;
  background: color-mix(in srgb, var(--ink) 5%, transparent);
  color: var(--ink);
}

.item.active {
  --ink-shift: 100ms ease-out;
  color: var(--ink);
}

/* The strip of an item, under what it holds and in the colors of the page. The one of the page shown unrolls out of
   the bay, over the edge of the page, overshoots and settles; the one it replaces rolls back in meanwhile. In the dark
   theme, the surface of the page is barely lighter than the bay: the strip is raised above it, with a light edge. */
.strip {
  --unroll: 520ms
    linear(0, 0.35 10%, 0.64 20%, 0.84 30%, 0.96 40%, 1.025 50%, 1.04 58%, 1.032 68%, 1.01 80%, 0.998 90%, 1);
  --roll-back: 220ms cubic-bezier(0.55, 0, 0.8, 0.4);
  position: absolute;
  inset: 0 auto 0 0;
  z-index: -1;
  width: 0;
  border: 1px solid light-dark(var(--chrome), rgb(255 255 255 / 0.1));
  border-radius: var(--radius-sm);
  background: light-dark(var(--surface), oklch(0.3 var(--shade-c) var(--tint-h)));
  box-shadow: var(--shadow-md);
  opacity: 0;
  transition:
    width var(--roll-back),
    opacity 60ms linear 160ms;
}

.active > .strip {
  width: calc(100% + var(--s3) + var(--strip-out));
  opacity: 1;
  transition:
    width var(--unroll),
    opacity 60ms linear;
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
  transition:
    opacity 120ms var(--ease-out),
    color var(--ink-shift);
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

/* Without motion the strip moves at once (base.css), and the inks with it. */
@media (prefers-reduced-motion: reduce) {
  .item,
  .count,
  .strip {
    transition-delay: 0s;
  }
}
</style>
