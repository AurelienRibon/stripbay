<script setup lang="ts">
import { MessageSquareText, TriangleAlert } from 'lucide-vue-next';
import { computed } from 'vue';
import { modelName } from '../../../src/core/agent-models';
import { resumeCommand } from '../../../src/core/resume-rules';
import type { TicketDetail, TicketSession } from '../../../src/core/types';
import AgentDot from '../components/AgentDot.vue';
import CopyButton from '../components/CopyButton.vue';
import RelTime from '../components/RelTime.vue';
import { claudeBlocker } from '../composables/claudeLogin';
import { useOverlay } from '../composables/overlay';
import { terminal } from '../composables/terminal';
import { vTooltip } from '../composables/tooltip';
import { contextColor, contextHint, contextLabel, effortLabel, modelTone } from '../lib/agent-setup';
import { liveStatus } from '../lib/live-status';
import { sessionPresence } from '../lib/presence';
import { useAgentTicker } from './agentTicker';
import CardTicker from './CardTicker.vue';
import DeleteAgent from './DeleteAgent.vue';
import OpenTerminal from './OpenTerminal.vue';
import ResumeAgent from './ResumeAgent.vue';
import RetryAgent from './RetryAgent.vue';
import { sessionBlockers } from './session-actions';
import { sessionLabel } from './sessions';
import StopAgent from './StopAgent.vue';

// A Claude Code session that worked on the ticket. First who it is and what it does: its name, while it runs the
// model (in its color) and effort it thinks with and the size of its context, its state, the API error it stopped
// on if any (and a button to tell it to retry), whether it hears the owner (the dot, and a line in words). Then its
// actions, one per line, in three groups by what they change: reading or opening its conversation (nothing),
// driving it in the background (the agent, and the ticket it holds), deleting it. Each tooltip says what happens
// behind the button; one that cannot run is greyed out, its tooltip says why. A long name wraps. Its branch and
// folder are left to the ticket's Branch section and the conversation's header. The session at work on the ticket
// shows what it does now, as at the bottom of the timeline. Stopped on a prompt of its terminal, it hears nothing
// until it is answered there: the button that opens its terminal moves up under its state, to stand out.
const props = defineProps<{ session: TicketSession; ticket: TicketDetail }>();

const command = computed(() => resumeCommand(props.session));
const status = computed(() => (props.session.live ? liveStatus(props.session.live) : null));
const apiError = computed(() => props.session.live?.apiError ?? null);
const blockers = computed(() => sessionBlockers(props.ticket, props.session, terminal.data.value, claudeBlocker.value));
const resumable = computed(() => blockers.value.resume === null);
const presence = computed(() => sessionPresence(props.session));
const asking = computed(() => presence.value === 'needs-you');
const answerHere = computed(() => asking.value && blockers.value.terminal === null);
const setup = computed(() => props.session.live?.setup ?? null);
const context = computed(() => props.session.live?.context ?? null);
const conversation = useOverlay('conversation');
const ticker = useAgentTicker();
const atWork = computed(() => ticker.session.value?.sessionId === props.session.sessionId);
const copyHint = computed(
  () => `Paste it in any terminal: it opens this conversation there, nothing else changes.\n${command.value}`,
);
</script>

<template>
  <div :class="['session', { live: session.live }]">
    <div class="who">
      <p class="name" v-tooltip="session.sessionId">{{ sessionLabel(session) }}</p>
      <p v-if="setup" class="setup">
        <span :class="['model', modelTone(setup.model)]" v-tooltip="setup.model">{{ modelName(setup.model) }}</span>
        <span v-if="setup.effort">{{ effortLabel(setup.effort) }} effort</span>
        <template v-if="context !== null">
          <span>·</span>
          <span class="context num" :style="{ color: contextColor(context) }" v-tooltip="contextHint(context)">
            {{ contextLabel(context) }}
          </span>
        </template>
      </p>
      <p class="state">
        <AgentDot v-if="presence" :presence="presence" />
        <span v-else class="ended" />
        <span :class="['status', presence]" v-tooltip="status?.hint">{{ status?.label ?? 'ended' }}</span>
        <span class="seen">· last seen <RelTime :at="session.lastSeenAt" /></span>
      </p>
      <div v-if="apiError" class="trouble">
        <TriangleAlert />
        <div class="said">
          <p>
            <span class="error">{{ apiError.message }}</span>
            {{ resumable ? 'It does nothing until it is resumed.' : 'It does nothing until it is told to go on.' }}
          </p>
          <RetryAgent :session="session" :api-error="apiError" :blocked="blockers.retry" />
        </div>
      </div>
      <p v-if="asking" class="hears asking">It asks you in its terminal: comments wait</p>
      <p v-else-if="session.listening" class="hears">Listening: your comments reach it</p>
      <p v-else-if="session.live" class="hears deaf">Not listening: your comments wait</p>
    </div>
    <CardTicker v-if="atWork" />
    <OpenTerminal
      v-if="answerHere"
      :session="session"
      :app="terminal.data.value?.chosen ?? null"
      :blocked="null"
      answer
    />
    <div class="actions">
      <hr />
      <button
        type="button"
        class="btn btn-ghost btn-sm"
        v-tooltip="'Read what it was asked, said and did. Changes nothing.'"
        @click="conversation.open(session.sessionId)"
      >
        <MessageSquareText />
        See conversation
      </button>
      <OpenTerminal
        v-if="!answerHere"
        :session="session"
        :app="terminal.data.value?.chosen ?? null"
        :blocked="blockers.terminal"
      />
      <CopyButton :text="command" label="Copy terminal command" :hint="copyHint" />
      <hr />
      <ResumeAgent :session="session" :blocked="blockers.resume" />
      <span><StopAgent :session="session" :blocked="blockers.stop" /></span>
      <hr />
      <span><DeleteAgent :session="session" :ticket="ticket" :blocked="blockers.delete" /></span>
    </div>
  </div>
</template>

<style scoped>
.session {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  padding: 10px 12px 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
}

.who {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.name {
  font-weight: 600;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.state,
.setup {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 6px;
  color: var(--ink-3);
  font-size: var(--text-xs);
}

.ended {
  flex: none;
  width: 7px;
  height: 7px;
  border: 1.5px solid var(--ink-4);
  border-radius: 50%;
}

.status {
  font-weight: 500;
}

.live .status {
  color: var(--ink-2);
}

.live .status.needs-you {
  color: var(--amber);
}

.live .status.stalled {
  color: var(--red);
}

.trouble {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 3px 0;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  background: var(--red-soft);
  color: var(--ink-2);
  font-size: var(--text-xs);
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.trouble svg {
  flex: none;
  width: 12px;
  height: 12px;
  margin-top: 2px;
  color: var(--red);
}

.trouble .said {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.trouble .error {
  display: block;
  color: var(--red);
  font-weight: 500;
}

.hears {
  color: var(--green);
  font-size: var(--text-xs);
  font-weight: 500;
}

.hears.deaf {
  color: var(--coral);
}

.hears.asking {
  color: var(--amber);
}

.model {
  color: var(--tone);
  font-weight: 600;
}

.context {
  font-weight: 500;
}

.actions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  margin: 0 -8px;
}

.actions hr {
  align-self: stretch;
  margin: 4px 8px;
  border: 0;
  border-top: 1px solid var(--line);
}
</style>
