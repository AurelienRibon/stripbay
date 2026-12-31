<script setup lang="ts">
import { Check, LoaderCircle } from 'lucide-vue-next';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { ListedApp } from '../../../src/core/types';
import SetupButton from '../components/SetupButton.vue';
import { useSetupHelp } from '../composables/appSetup';
import { growIn, shrinkOut, useHeightGlide } from './motion';

// Above the tickets of an app where no agent can start yet: what is done, what is left, and the button for it. It
// follows what the owner does elsewhere (his answer in a terminal), shows all is done for a moment, then goes.
const props = defineProps<{ app: ListedApp }>();

const DONE_MS = 2400;

const help = useSetupHelp(() => props.app);
const left = computed(() => props.app.setup?.left ?? null);
const shown = ref(left.value !== null);
const folder = ref(props.app.setup?.folder ?? null); // kept once all is done
const card = ref<HTMLElement>();
let leaving: ReturnType<typeof setTimeout> | undefined;

useHeightGlide(() => card.value, help.waiting); // its words change, on more lines or fewer

const steps = computed((): Step[] => [
  { title: 'Folder', state: left.value && left.value !== 'trust' ? 'now' : 'done' },
  { title: 'Trusted by Claude Code', state: !left.value ? 'done' : left.value === 'trust' ? 'now' : 'later' },
]);

watch(
  () => props.app.setup,
  (setup) => {
    clearTimeout(leaving);
    if (setup) {
      shown.value = true;
      folder.value = setup.folder;
    } else {
      leaving = setTimeout(() => (shown.value = false), DONE_MS);
    }
  },
);
onBeforeUnmount(() => clearTimeout(leaving));
</script>

<script lang="ts">
interface Step {
  title: string;
  state: 'done' | 'now' | 'later';
}
</script>

<template>
  <Transition :css="false" @enter="growIn" @leave="shrinkOut">
    <div v-if="shown" class="room">
      <section ref="card" :class="['setup', { ready: !left }]" aria-labelledby="setup-title" aria-live="polite">
        <h2 id="setup-title">
          {{ left ? `Agents cannot start in ${app.name} yet` : `Agents can start in ${app.name}` }}
        </h2>
        <ol class="steps">
          <li v-for="(step, index) in steps" :key="step.title" :class="['step', step.state]">
            <span class="box" aria-hidden="true">
              <Check v-if="step.state === 'done'" class="check" />
              <LoaderCircle v-else-if="step.state === 'now' && help.waiting.value" class="spinner" />
            </span>
            <p class="title">
              {{ step.title }}
              <span class="visually-hidden">{{ step.state === 'done' ? '(done)' : '(to do)' }}</span>
              <code v-if="index === 0 && folder">{{ folder }}</code>
            </p>
            <Transition :css="false" @enter="growIn" @leave="shrinkOut">
              <div v-if="step.state === 'now'" class="help">
                <p class="why">{{ help.why.value }}</p>
                <SetupButton :app="app" :help="help" />
              </div>
            </Transition>
          </li>
        </ol>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
/* Holds the space below the card too, as a margin of the card: folded, the room is nothing at all. */
.room {
  display: flow-root;
  container-type: inline-size;
}

.resizing {
  overflow: hidden;
}

.setup {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  margin-bottom: var(--s4);
  padding: var(--s4) var(--s5);
  border: 1px solid var(--amber-line);
  border-radius: var(--radius-md);
  background: var(--amber-soft);
  transition:
    background-color 300ms var(--ease-out),
    border-color 300ms var(--ease-out);
}

.setup.ready {
  border-color: color-mix(in srgb, var(--green) 26%, transparent);
  background: var(--green-soft);
}

h2 {
  font-size: var(--text-lg);
}

.steps {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.step {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: center;
  column-gap: 10px;
}

.box {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border: 1.5px solid color-mix(in srgb, var(--amber) 60%, transparent);
  border-radius: 5px;
  background: var(--surface);
  color: var(--amber);
  transition:
    background-color 200ms var(--ease-out),
    border-color 200ms var(--ease-out);
}

.done .box {
  border-color: var(--green);
  background: var(--green);
  color: light-dark(#fff, #0d1a14);
}

.later .box {
  border-color: var(--line-strong);
}

.box svg {
  width: 12px;
  height: 12px;
  stroke-width: 3;
}

.check {
  animation: tick 260ms var(--ease-out);
}

.spinner {
  animation: spin 900ms linear infinite;
}

.title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: var(--s2);
  font-weight: 500;
}

.title code {
  color: var(--ink-2);
  font-size: var(--text-sm);
  font-weight: 400;
  overflow-wrap: anywhere;
}

.later .title {
  color: var(--ink-3);
}

.help {
  display: flex;
  grid-column: 2;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--s2) var(--s4);
}

.why {
  max-width: 84ch;
  color: var(--ink-2);
  text-wrap: pretty;
}

@container (max-width: 560px) {
  .help {
    flex-direction: column;
    align-items: flex-start;
  }
}

@keyframes tick {
  from {
    opacity: 0;
    scale: 0.4;
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
