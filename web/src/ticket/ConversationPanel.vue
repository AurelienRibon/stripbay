<script setup lang="ts">
import { X } from 'lucide-vue-next';
import { computed } from 'vue';
import type { TicketSession } from '../../../src/core/types';
import AgentDot from '../components/AgentDot.vue';
import ModalDialog from '../components/ModalDialog.vue';
import { tildePath } from '../lib/format';
import { sessionPresence } from '../lib/presence';
import ConversationLog from './ConversationLog.vue';
import { sessionLabel } from './sessions';

// The conversation of an agent session, in a sheet over the ticket. The log mounts when the sheet opens:
// the conversation is fetched then, never before. Closing, the sheet slides out with the last one it showed.
const props = defineProps<{ session: TicketSession | null }>();
const emit = defineEmits<{ close: [] }>();

const shown = computed<TicketSession | null>((previous) => props.session ?? previous ?? null);
</script>

<template>
  <ModalDialog :open="session !== null" label="Agent conversation" size="side" @close="emit('close')">
    <div v-if="shown" class="sheet">
      <header class="bar">
        <AgentDot v-if="sessionPresence(shown)" :presence="sessionPresence(shown) ?? 'deaf'" />
        <span v-else class="ended" />
        <span class="label">
          <span class="title truncate">{{ sessionLabel(shown) }}</span>
          <span class="where mono truncate">
            {{ tildePath(shown.cwd) }}<template v-if="shown.branch"> on {{ shown.branch }}</template>
          </span>
        </span>
        <button type="button" class="btn btn-sm btn-ghost btn-icon" aria-label="Close" @click="emit('close')">
          <X />
        </button>
      </header>
      <ConversationLog :session="shown" />
    </div>
  </ModalDialog>
</template>

<style scoped>
.sheet {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: var(--s3) var(--s3) var(--s3) var(--s5);
  border-bottom: 1px solid var(--line);
}

.ended {
  flex: none;
  width: 7px;
  height: 7px;
  border: 1.5px solid var(--ink-4);
  border-radius: 50%;
}

.label {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.title {
  font-weight: 600;
}

.where {
  color: var(--ink-3);
  font-size: 11.5px;
}
</style>
