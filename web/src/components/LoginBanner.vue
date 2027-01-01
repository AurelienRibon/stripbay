<script setup lang="ts">
import { Check, LogIn, TriangleAlert } from 'lucide-vue-next';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { LOG_IN } from '../../../src/core/claude-login-rules';
import { TERMINAL_APP_NAMES } from '../../../src/core/types';
import { growIn, shrinkOut, useHeightGlide } from '../app/motion';
import { loggedOut } from '../composables/claudeLogin';
import { terminal } from '../composables/terminal';
import { attempt } from '../composables/toast';
import { openToLogIn } from '../lib/api';
import CommandLine from '../overview/CommandLine.vue';

// Over every page while Claude Code is logged out, with the button that logs in. It stays at the top of the window as
// the page scrolls: what sticks there too goes under it, `--banner-height` down. Logged in again, wherever that was
// done, it says so for a moment, then goes.
const DONE_MS = 2400;

const shown = ref(loggedOut.value);
const opening = ref(false);
const opened = ref(false); // a terminal is open on the login
const card = ref<HTMLElement>();
let leaving: ReturnType<typeof setTimeout> | undefined;

const terminalName = computed(() => {
  const chosen = terminal.data.value?.chosen;
  return chosen ? TERMINAL_APP_NAMES[chosen] : null;
});
const title = computed(() => (loggedOut.value ? 'Claude Code is logged out' : 'Claude Code is logged in again'));
const what = computed(() => {
  if (!loggedOut.value) return 'What was waiting for it starts now.';
  if (opened.value) return 'Finish in your browser. Stripbay sees it by itself.';
  return 'Until you log in again, no agent can start or answer, and Stripbay takes no new ticket or message.';
});
const label = computed(() => {
  if (opening.value) return `Opening ${terminalName.value}…`;
  return opened.value ? `Open ${terminalName.value} again` : 'Log in';
});

useHeightGlide(
  () => card.value,
  () => [what.value, label.value], // on more lines or fewer
);

watch(loggedOut, (out) => {
  clearTimeout(leaving);
  opened.value = false;
  if (out) shown.value = true;
  else leaving = setTimeout(() => (shown.value = false), DONE_MS);
});

async function logIn(): Promise<void> {
  opening.value = true;
  opened.value = (await attempt(openToLogIn)) !== null;
  opening.value = false;
}

// Followed on its way in and out too: what is under the banner moves along with it.
const sizes = new ResizeObserver(([entry]) => {
  setHeight(entry?.contentRect.height ?? 0);
  holdPage();
});

function enter(el: Element, done: () => void): void {
  sizes.observe(el);
  growIn(el, () => {
    held = null;
    done();
  });
}

function left(): void {
  sizes.disconnect();
  setHeight(0);
  holdPage();
  held = null;
}

// A scrolled page stays as it is on screen, the banner comes and goes over it. Browsers hold it by themselves (scroll
// anchoring), but WebKit does it a second later on some pages, all at once.
let held: { el: Element; top: number } | null = null;
watch(shown, () => (held = window.scrollY > 0 ? inSight() : null), { flush: 'pre' });

function holdPage(): void {
  if (!held?.el.isConnected) return;
  const moved = held.el.getBoundingClientRect().top - held.top;
  if (Math.abs(moved) >= 0.5) window.scrollBy({ top: moved, behavior: 'instant' });
}

// Something of the page, in the middle of the window.
function inSight(): { el: Element; top: number } | null {
  const page = document.querySelector('main')?.getBoundingClientRect();
  const el = page && document.elementFromPoint(page.left + page.width / 3, window.innerHeight / 2);
  return el ? { el, top: el.getBoundingClientRect().top } : null;
}

function setHeight(px: number): void {
  document.documentElement.style.setProperty('--banner-height', `${px}px`);
}

onBeforeUnmount(() => {
  clearTimeout(leaving);
  sizes.disconnect();
  setHeight(0);
});
</script>

<template>
  <Transition :css="false" appear @enter="enter" @leave="shrinkOut" @after-leave="left">
    <div v-if="shown" class="room">
      <section ref="card" :class="['banner', { back: !loggedOut }]" role="alert">
        <Transition name="turn" mode="out-in">
          <div :key="title" class="said">
            <component :is="loggedOut ? TriangleAlert : Check" class="icon" aria-hidden="true" />
            <div>
              <h2>{{ title }}</h2>
              <p>{{ what }}</p>
            </div>
          </div>
        </Transition>
        <Transition name="turn">
          <div v-if="loggedOut" class="log-in">
            <button v-if="terminalName" type="button" class="btn" :disabled="opening" @click="logIn">
              <LogIn />{{ label }}
            </button>
            <CommandLine v-else :text="LOG_IN" hint="Copy the command, to run in a terminal" />
          </div>
        </Transition>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
/* Above the heads that stick to the top of the pages and the titles in flight, under the toasts. */
.room {
  position: sticky;
  top: 0;
  z-index: 9;
  container-type: inline-size;
}

.resizing {
  overflow: hidden;
}

.banner {
  display: flex;
  align-items: center;
  gap: var(--s4);
  padding: var(--s4) var(--s10);
  background: #b93420; /* a deep red in both themes: the pale one of the dark theme is for text */
  color: #fff;
  transition: background-color 400ms ease;
}

.banner.back {
  background: #0b7a50;
}

.said {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--s4);
  min-width: 0;
}

.icon {
  flex: none;
  width: 26px;
  height: 26px;
}

h2 {
  font-size: var(--text-xl);
  font-weight: 700;
}

.said p {
  font-size: var(--text-md);
  text-wrap: pretty;
}

.log-in {
  flex: none;
  color: var(--ink);
}

.log-in .btn {
  border-color: transparent;
  background: #fff;
  color: #a32b19;
  font-weight: 600;
}

.log-in .btn:hover {
  background: #fdecea;
}

.turn-enter-active,
.turn-leave-active {
  transition: opacity 180ms ease;
}

.turn-enter-from,
.turn-leave-to {
  opacity: 0;
}

@container (max-width: 640px) {
  .banner {
    flex-direction: column;
    align-items: stretch;
    gap: var(--s3);
    padding: var(--s3) var(--s5);
  }

  .log-in {
    align-self: flex-end;
  }
}
</style>
