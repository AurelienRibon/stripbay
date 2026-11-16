<script setup lang="ts">
import { FolderInput } from 'lucide-vue-next';
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { TicketDetail } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';
import OptionMenu from '../components/OptionMenu.vue';
import { requestRefresh } from '../composables/live';
import { visibleApps } from '../composables/privacy';
import { attempt } from '../composables/toast';
import { moveTicket } from '../lib/api';

// Moves a ticket created in the wrong app to the right one. It takes the next id there: the page follows it.
const props = defineProps<{ ticket: TicketDetail }>();

const router = useRouter();
const options = computed(() => visibleApps.value.map((app) => ({ value: app.key, label: app.name })));
const colors = computed(() => new Map(visibleApps.value.map((app) => [app.key, app.color])));

async function move(app: string): Promise<void> {
  const moved = await attempt(() => moveTicket(props.ticket.id, app));
  if (!moved) return;
  await router.replace({ name: 'ticket', params: { ticketId: moved.id } });
  requestRefresh();
}
</script>

<template>
  <OptionMenu :options="options" :model-value="ticket.app" label="Move to another app" @select="move">
    <template #trigger>
      <span class="btn btn-ghost btn-sm">
        <FolderInput />
        Move to another app
      </span>
    </template>
    <template #option="{ value }"><AppDot :color="colors.get(value) ?? ''" /></template>
  </OptionMenu>
</template>
