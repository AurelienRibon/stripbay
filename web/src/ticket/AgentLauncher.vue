<script setup lang="ts">
import { CalendarClock, Play } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import type { AgentLaunch, Ticket } from '../../../src/core/types';
import { appOfTicketId } from '../composables/apps';
import { loggedOut } from '../composables/claudeLogin';
import { requestRefresh } from '../composables/live';
import { endLaunch, isLaunching, startLaunch } from '../composables/launches';
import { vTooltip } from '../composables/tooltip';
import { attempt, showTicketToast } from '../composables/toast';
import { lastAgent, rememberAgent } from '../composables/ui-settings';
import { launchAgent, scheduleTicket, unscheduleTicket } from '../lib/api';
import { localInputValue, startTime } from '../lib/time';
import AgentSetup from './AgentSetup.vue';
import { foldAway, unfold } from './fold';
import ScheduledStart from './ScheduledStart.vue';
import LoggedOutNote from '../components/LoggedOutNote.vue';
import SetupNotice from './SetupNotice.vue';
import StartAtField from './StartAtField.vue';

// Starts a Claude Code agent on the ticket, on the model and at the effort set here: the card says all of
// what will run. The choice is kept for the next ticket. The clock next to Launch schedules that agent instead, at a
// time picked on the card: Stripbay launches it then, by itself. A scheduled ticket shows when, and with what, in
// place of the card, which comes back to change either. Where no agent can start yet, the card says what to do first.
// `leave`: launching ends the visit of where the card is shown (the ticket's page, the popover of the list).
const props = defineProps<{
  ticket: Pick<Ticket, 'id' | 'pendingAgent' | 'startAt'>;
  leave: () => void | Promise<void>;
}>();

const app = computed(() => appOfTicketId(props.ticket.id));
const choice = ref(lastAgent());
const later = ref(false); // the card schedules the agent instead of launching it
const editing = ref(false); // the card is open on the schedule of the ticket, to change it
const startAt = ref('');
const saving = ref(false);
// While the request runs (the list's button shows it, the card being gone by then), and while the agent chosen
// with the new ticket waits for its rewrite.
const launching = computed(() => isLaunching(props.ticket));
const schedule = computed(() =>
  props.ticket.startAt && props.ticket.pendingAgent
    ? { startAt: props.ticket.startAt, agent: props.ticket.pendingAgent }
    : null,
);
const startValid = computed(() => startAt.value !== '' && new Date(startAt.value).getTime() > Date.now());

watch(choice, rememberAgent);

async function launch(options: AgentLaunch = choice.value): Promise<void> {
  const { id } = props.ticket;
  startLaunch(id);
  await props.leave();
  const launched = await attempt(() => launchAgent(id, { ...options }));
  endLaunch(id, launched !== null);
  if (!launched) return;
  showTicketToast(id, 'agent launched');
  requestRefresh();
}

// The next hour at least half an hour from now: a time the owner rarely keeps, but a good place to start from.
function scheduleLater(): void {
  const hour = 3_600_000;
  startAt.value = localInputValue(Math.ceil((Date.now() + hour / 2) / hour) * hour);
  later.value = true;
}

function change(): void {
  if (!schedule.value) return;
  choice.value = { ...schedule.value.agent };
  startAt.value = localInputValue(Date.parse(schedule.value.startAt));
  later.value = true;
  editing.value = true;
}

function back(): void {
  later.value = false;
  editing.value = false;
}

async function save(): Promise<void> {
  const { id } = props.ticket;
  const at = new Date(startAt.value).toISOString();
  const saved = await busy(() => scheduleTicket(id, { startAt: at, agent: { ...choice.value } }));
  if (!saved) return;
  back();
  showTicketToast(id, `agent scheduled, ${startTime(at, Date.now())}`);
  requestRefresh();
}

async function remove(): Promise<void> {
  const { id } = props.ticket;
  if (!(await busy(() => unscheduleTicket(id)))) return;
  showTicketToast(id, 'schedule removed');
  requestRefresh();
}

async function busy<T>(call: () => Promise<T>): Promise<T | null> {
  saving.value = true;
  try {
    return await attempt(call);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <ScheduledStart
    v-if="schedule && !editing"
    :start-at="schedule.startAt"
    :agent="schedule.agent"
    :busy="saving || launching"
    @change="change"
    @remove="remove"
    @launch="launch(schedule.agent)"
  />
  <AgentSetup v-else v-model="choice">
    <Transition :css="false" @enter="unfold" @leave="foldAway">
      <SetupNotice v-if="app?.setup" :app="app" />
    </Transition>
    <LoggedOutNote v-if="!later" />
    <StartAtField v-if="later" v-model="startAt" />
    <div v-if="later" class="actions">
      <button type="button" class="btn" @click="back">Cancel</button>
      <button type="button" class="btn btn-primary grow" :disabled="!startValid || saving" @click="save">
        <CalendarClock />{{ editing ? 'Save schedule' : 'Schedule' }}
      </button>
    </div>
    <div v-else class="actions">
      <button
        type="button"
        class="btn btn-primary grow"
        :disabled="launching || loggedOut || !!app?.setup"
        @click="launch()"
      >
        <Play />
        {{ launching ? 'Launching…' : 'Launch agent' }}
      </button>
      <button
        type="button"
        class="btn btn-icon"
        :disabled="launching"
        aria-label="Schedule it"
        v-tooltip="'Schedule it: Stripbay launches this agent by itself at a time you pick'"
        @click="scheduleLater"
      >
        <CalendarClock />
      </button>
    </div>
  </AgentSetup>
</template>

<style scoped>
.actions {
  display: flex;
  gap: 6px;
}

.grow {
  flex: 1 1 auto;
}
</style>
