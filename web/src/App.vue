<script setup lang="ts">
import { ref, watchEffect } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ChatDock from './chat/ChatDock.vue';
import AppDialog from './components/AppDialog.vue';
import AppSidebar from './components/AppSidebar.vue';
import IdCompleter from './components/IdCompleter.vue';
import LoginBanner from './components/LoginBanner.vue';
import NewTicketDialog from './components/NewTicketDialog.vue';
import StateMessage from './components/StateMessage.vue';
import ToastStack from './components/ToastStack.vue';
import TooltipLayer from './components/TooltipLayer.vue';
import { apps } from './composables/apps';
import { ticketOpen, useLeaveTicket } from './composables/leave';
import { useNewTicket } from './composables/newTicket';
import { visibleAppOfTicketId } from './composables/privacy';
import { useShortcuts } from './composables/shortcuts';
import { documentTitle } from './composables/title';
import UnpinPrompt from './pins/UnpinPrompt.vue';

const route = useRoute();
const router = useRouter();
const newTicket = useNewTicket();
const chatDock = ref<InstanceType<typeof ChatDock>>();
const leaveTicket = useLeaveTicket();

watchEffect(() => (document.title = documentTitle.value));

useShortcuts({
  newTicket: () => newTicket.type(currentAppKey()),
  dictateTicket: () => newTicket.dictate(currentAppKey()),
  focusSearch: () => document.getElementById('global-search')?.focus(),
  askAgent: () => void chatDock.value?.ask(),
  closeChat: () => chatDock.value?.dismiss() ?? false,
  goOverview: () => void router.push('/'),
  back,
});

// The app the user is looking at: the app page, or the app of the open ticket (by id prefix).
function currentAppKey(): string | null {
  if (route.name === 'app') return String(route.params.appKey);
  if (route.name === 'ticket') return visibleAppOfTicketId(String(route.params.ticketId))?.key ?? null;
  return null;
}

// Leaves the open ticket. Says whether there was one.
function back(): boolean {
  if (!ticketOpen(route)) return false;
  void leaveTicket();
  return true;
}
</script>

<template>
  <div class="shell">
    <AppSidebar />
    <!-- The banner stays put while pages come and go: only main moves (pageTransition.ts). -->
    <div class="column">
      <LoginBanner />
      <main class="main">
        <!-- Every page needs the apps: without them, say so rather than show an empty Stripbay. -->
        <div v-if="apps.error.value && !apps.data.value" class="unreachable">
          <StateMessage title="Could not load Stripbay" tone="error">
            {{ apps.error.value }}
            <button type="button" class="btn btn-sm" @click="apps.reload()">Retry</button>
          </StateMessage>
        </div>
        <RouterView v-else />
      </main>
    </div>
  </div>
  <NewTicketDialog />
  <AppDialog />
  <UnpinPrompt />
  <ChatDock ref="chatDock" />
  <ToastStack />
  <TooltipLayer />
  <IdCompleter :app-key="currentAppKey()" />
</template>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
  min-height: 100vh;
}

.column {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.main {
  flex: 1;
}

/* The page shown, which stops at its own max width: the toasts center on it. A page with a column on its right
   gives the name to the part on its left too, which wins: the last element of the name in the tree does. */
.main > :deep(*) {
  anchor-name: --page;
}

.unreachable {
  max-width: 720px;
  padding: var(--s8) var(--s10);
}

.unreachable :deep(.btn) {
  display: flex;
  width: fit-content;
}
</style>
