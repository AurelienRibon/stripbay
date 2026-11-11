<script setup lang="ts">
import { watchEffect } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppSidebar from './components/AppSidebar.vue';
import NewTicketDialog from './components/NewTicketDialog.vue';
import ToastStack from './components/ToastStack.vue';
import { apps } from './composables/apps';
import { useOverlay } from './composables/overlay';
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
  if (route.name === 'ticket') return appKeyOfTicket(String(route.params.ticketId));
  return null;
}

function appKeyOfTicket(ticketId: string): string | null {
  const prefix = ticketId.slice(0, ticketId.lastIndexOf('-')).toUpperCase();
  return apps.data.value?.find((app) => app.prefix === prefix)?.key ?? null;
}
</script>

<template>
  <div class="shell">
    <AppSidebar />
    <main class="main">
      <RouterView />
    </main>
  </div>
  <NewTicketDialog />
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

@media (max-width: 1000px) {
  .shell {
    --sidebar-width: 216px;
  }
}
</style>
