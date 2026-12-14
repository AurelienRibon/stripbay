<script setup lang="ts">
import { GitMerge, Hourglass } from 'lucide-vue-next';
import { computed } from 'vue';
import AgentDot from '../components/AgentDot.vue';
import RaisedHand from '../components/RaisedHand.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { sessionPresence } from '../lib/presence';
import { callKind } from './calls';
import { stripMode, type Strip } from './strips';

// Why a strip is in the rack, as a glyph: the kind of a call, whether the agent of a ticket in progress hears the
// owner, the status of a ticket closed, an hourglass for one set aside.
const props = defineProps<{ strip: Strip }>();

const kind = computed(() => (props.strip.group === 'call' ? callKind(props.strip.call) : null));
const presence = computed(() => {
  const session = props.strip.ticket.sessions[0];
  return session ? sessionPresence(session) : null;
});
</script>

<template>
  <span :class="['strip-glyph', `tone-${stripMode(strip).tone}`]">
    <RaisedHand v-if="kind === 'request'" class="icon" />
    <GitMerge v-else-if="kind === 'unmerged'" class="icon" aria-hidden="true" />
    <Hourglass v-else-if="strip.group === 'waiting'" class="icon" aria-hidden="true" />
    <StatusIcon v-else-if="strip.group !== 'working'" :status="strip.ticket.status" :size="13" />
    <AgentDot v-else-if="presence" :presence="presence" />
    <span v-else class="nobody" />
  </span>
</template>

<style scoped>
.strip-glyph {
  display: inline-grid;
  place-items: center;
  color: var(--tone);
}

.icon {
  width: 13px;
  height: 13px;
}

/* A ticket in progress whose session ended: nobody is on it. */
.nobody {
  width: 7px;
  height: 7px;
  border: 1.5px solid var(--ink-4);
  border-radius: 50%;
}
</style>
