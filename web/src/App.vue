<script setup lang="ts">
import { watchEffect } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppDialog from './components/AppDialog.vue';
import AppSidebar from './components/AppSidebar.vue';
import NewTicketDialog from './components/NewTicketDialog.vue';
import StateMessage from './components/StateMessage.vue';
import ToastStack from './components/ToastStack.vue';
import { apps } from './composables/apps';
import { useOverlay } from './composables/overlay';
import { visibleAppOfTicketId } from './composables/privacy';
import { useShortcuts } from './composables/shortcuts';
import { documentTitle } from './composables/title';

const route = useRoute();
const router = useRouter();
const newTicket = useOverlay('new');

watchEffect(() => (document.title = documentTitle.value));

useShortcuts({
  newTicket: () => newTicket.open(currentAppKey() ?? '1'),
  focusSearch: () => document.getElementById('global-search')?.focus(),
  goOverview: () => void router.push('/'),
  back: () => {
    if (route.name !== 'ticket') return;
    const appKey = currentAppKey();
    if (window.history.state?.back) router.back();
    else void router.push(appKey ? `/a/${appKey}` : '/');
  },
});

// The app the user is looking at: the app page, or the app of the open ticket (by id prefix).
function currentAppKey(): string | null {
  if (route.name === 'app') return String(route.params.appKey);
  if (route.name === 'ticket') return visibleAppOfTicketId(String(route.params.ticketId))?.key ?? null;
  return null;
}
</script>

<template>
  <div class="shell">
    <AppSidebar />
    <main class="main">
      <!-- Every page needs the apps: without them, say so rather than show an empty Docket. -->
      <div v-if="apps.error.value && !apps.data.value" class="unreachable">
        <StateMessage title="Could not load Docket" tone="error">
          {{ apps.error.value }}
          <button type="button" class="btn btn-sm" @click="apps.reload()">Retry</button>
        </StateMessage>
      </div>
      <RouterView v-else />
    </main>
  </div>
  <NewTicketDialog />
  <AppDialog />
  <ToastStack />
</template>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
  min-height: 100vh;
}

.main {
  min-width: 0;
}

.unreachable {
  max-width: 720px;
  padding: var(--s8) var(--s10);
}

.unreachable :deep(.btn) {
  display: flex;
  width: fit-content;
}

@media (max-width: 1000px) {
  .shell {
    --sidebar-width: 216px;
  }
}
</style>
