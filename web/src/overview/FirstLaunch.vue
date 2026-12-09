<script setup lang="ts">
import { ChevronRight, Plus } from 'lucide-vue-next';
import { computed } from 'vue';
import type { TicketStatus } from '../../../src/core/types';
import BrandMark from '../components/BrandMark.vue';
import StatusIcon from '../components/StatusIcon.vue';
import { doctor, machineProblems } from '../composables/doctor';
import { useOverlay } from '../composables/overlay';
import { STATUS_META } from '../lib/meta';
import CommandLine from './CommandLine.vue';
import MachineReadiness from './MachineReadiness.vue';
import WelcomeStep from './WelcomeStep.vue';

// Shown until the first app: what Stripbay does, the life of a ticket in the words of the interface, then the steps
// to a first ticket an agent works on. This Mac first, as the checks of Settings see it.
const newApp = useOverlay('new-app');

const machineReady = computed(() => !!doctor.data.value && !machineProblems.value.length);
const machineNote = computed(() => {
  const left = machineProblems.value.length;
  return left ? `${left} to set up` : undefined;
});

const LIFE: { status: TicketStatus; what: string }[] = [
  { status: 'todo', what: 'you write it' },
  { status: 'doing', what: 'an agent works on it' },
  { status: 'review', what: 'you check its work' },
  { status: 'done', what: 'approved and merged' },
];
const SESSION_PROMPT = 'Use the stripbay skill: take the next ticket.';
</script>

<template>
  <section class="welcome" aria-labelledby="welcome-title">
    <header class="hero">
      <BrandMark class="mark" />
      <h2 id="welcome-title">Welcome to Stripbay</h2>
      <p class="lead">
        Write tickets, hand them to Claude Code agents, and review what they deliver. Three steps to your first one.
      </p>
    </header>

    <ol class="life" aria-label="The life of a ticket">
      <li v-for="(stage, index) in LIFE" :key="stage.status" class="stage">
        <ChevronRight v-if="index" class="arrow" aria-hidden="true" />
        <StatusIcon :status="stage.status" :size="16" />
        <span class="status">{{ STATUS_META[stage.status].label }}</span>
        <span class="what">{{ stage.what }}</span>
      </li>
    </ol>

    <ol class="steps">
      <WelcomeStep :number="1" title="Get this Mac ready" :state="machineReady ? 'done' : 'now'" :note="machineNote">
        <MachineReadiness />
      </WelcomeStep>

      <WelcomeStep :number="2" title="Create your first app" state="now">
        <p>An app is a project you work on: its tickets, and the folder of its code, where its agents work.</p>
        <button type="button" class="btn btn-primary" @click="newApp.open()">
          <Plus />
          Create an app
        </button>
      </WelcomeStep>

      <WelcomeStep :number="3" title="Hand it a ticket" state="later">
        <p>
          On the page of your app, write what you want done and press Enter, then Launch an agent on it. It works in a
          worktree of its own, journals its steps, and asks you when it needs you.
        </p>
        <p>Or from a Claude Code session in the folder of your app, ask:</p>
        <CommandLine :text="SESSION_PROMPT" hint="Copy the prompt" />
      </WelcomeStep>
    </ol>

    <p class="extras">
      <RouterLink to="/settings">Settings</RouterLink> has more for later: Sonnet to rewrite the tickets you type,
      dictation, the terminal your sessions open in.
    </p>
  </section>
</template>

<style scoped>
.welcome {
  max-width: 760px;
  padding-top: var(--s6);
  container-type: inline-size;
}

/* The links of its sentences, to Settings. */
.welcome :deep(p > a) {
  color: var(--accent);
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  text-decoration-color: color-mix(in srgb, var(--accent) 40%, transparent);
}

.mark {
  width: 36px;
  height: 36px;
}

h2 {
  margin-top: var(--s4);
  font-size: var(--text-3xl);
  letter-spacing: -0.015em;
}

.lead {
  max-width: 56ch;
  margin-top: 6px;
  color: var(--ink-2);
  font-size: var(--text-lg);
  text-wrap: pretty;
}

/* The statuses a ticket goes through, with their glyphs: the lists of every page speak them. */
.life {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--s3) var(--s6);
  margin: var(--s6) 0 0;
  padding: var(--s3) var(--s5);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  list-style: none;
}

.stage {
  position: relative;
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  align-content: start;
  align-items: center;
  gap: 2px var(--s2);
}

.arrow {
  position: absolute;
  top: 2px;
  left: calc(-1 * var(--s6) / 2 - 7px);
  width: 14px;
  height: 14px;
  color: var(--ink-4);
}

.status {
  font-weight: 600;
}

.what {
  grid-column: 2;
  color: var(--ink-3);
  font-size: var(--text-sm);
}

@container (max-width: 560px) {
  .life {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .stage:nth-child(3) .arrow {
    display: none;
  }
}

.steps {
  margin: var(--s10) 0 0;
  padding: 0;
  list-style: none;
}

.extras {
  max-width: 64ch;
  margin-top: var(--s10);
  padding-top: var(--s5);
  border-top: 1px solid var(--line);
  color: var(--ink-3);
}
</style>
