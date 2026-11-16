<script setup lang="ts">
import { FolderInput } from 'lucide-vue-next';
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { isMovable } from '../../../src/core/move-rules';
import type { TicketDetail } from '../../../src/core/types';
import AppDot from '../components/AppDot.vue';
import AppTooltip from '../components/AppTooltip.vue';
import OptionMenu from '../components/OptionMenu.vue';
import { requestRefresh } from '../composables/live';
import { visibleApps } from '../composables/privacy';
import { attempt } from '../composables/toast';
import { moveTicket } from '../lib/api';

// Moves a ticket created in the wrong app to the right one. It takes the next id there: the page follows it.
// When it cannot move, the button stays, greyed, and its tooltip says why.
const props = defineProps<{ ticket: TicketDetail }>();

const router = useRouter();
const options = computed(() => visibleApps.value.map((app) => ({ value: app.key, label: app.name })));
const colors = computed(() => new Map(visibleApps.value.map((app) => [app.key, app.color])));
const blocked = computed(() => whyStuck(props.ticket, visibleApps.value.length));

async function move(app: string): Promise<void> {
  const moved = await attempt(() => moveTicket(props.ticket.id, app));
  if (!moved) return;
  await router.replace({ name: 'ticket', params: { ticketId: moved.id } });
  requestRefresh();
}
</script>

<template>
  <!-- A disabled button gets no hover: the tooltip's wrapper does. -->
  <AppTooltip v-if="blocked" :text="blocked">
    <button type="button" class="btn btn-ghost btn-sm" disabled>
      <FolderInput />
      Move to another app
    </button>
  </AppTooltip>
  <OptionMenu v-else :options="options" :model-value="ticket.app" label="Move to another app" @select="move">
    <template #trigger>
      <span class="btn btn-ghost btn-sm">
        <FolderInput />
        Move to another app
      </span>
    </template>
    <template #option="{ value }"><AppDot :color="colors.get(value) ?? ''" /></template>
  </OptionMenu>
</template>

<script lang="ts">
// Why the ticket cannot move, or undefined when it can: it moves while nobody worked on it, to another app.
function whyStuck(ticket: TicketDetail, apps: number): string | undefined {
  if (apps < 2) return 'There is no other app to move it to.';
  if (isMovable(ticket)) return undefined;
  const work = ticket.prs.length > 0 ? 'It has a pull request' : 'An agent already worked on it';
  return `${work}: only a ticket nobody worked on can move.`;
}
</script>
