<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';

// A native modal <dialog>: top layer, focus trap and Esc for free. Esc and a click on the backdrop
// ask the owner to close (`close`), which keeps the open state in one place (the URL, usually). A click
// counts on the backdrop only when it also started there: a text selection released outside does not.
// `keep` leaves the content mounted while closed, so what was typed in it survives a close.
// It closes once its exit has played, still in the top layer with its veil: WebKit keeps no closed dialog there (no
// `overlay` transition) and would cut both at once. On its way out it is marked `data-leaving` and keeps its content.
const props = defineProps<{
  open: boolean;
  label: string;
  size?: 'small' | 'medium' | 'full' | 'side';
  keep?: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const dialog = ref<HTMLDialogElement>();
const leaving = ref(false);

onMounted(sync);
watch(() => props.open, sync, { flush: 'post' });

function sync(): void {
  const element = dialog.value;
  if (!element) return;
  if (props.open) {
    leaving.value = false; // opened again on its way out: it turns back
    if (element.open) return;
    element.showModal();
    element.focus(); // rather than the first button: no stray focus ring, keys still reach the dialog
  } else if (element.open && !leaving.value) void leave(element);
}

function onCancel(event: Event): void {
  event.preventDefault();
  emit('close');
}

let pressedOnBackdrop = false;

function onMousedown(event: MouseEvent): void {
  pressedOnBackdrop = event.target === dialog.value;
}

function onClick(event: MouseEvent): void {
  if (pressedOnBackdrop && event.target === dialog.value) emit('close');
  pressedOnBackdrop = false;
}

let exits = 0;

async function leave(element: HTMLDialogElement): Promise<void> {
  const exit = ++exits;
  leaving.value = true;
  await nextTick(); // marked: its exit transitions start
  await Promise.allSettled(ownAnimations(element).map((animation) => animation.finished));
  if (exit !== exits || !leaving.value) return; // opened again meanwhile
  leaving.value = false;
  element.close();
}

// The transitions of the dialog and of its veil, not those of its content (a spinner never ends).
function ownAnimations(element: HTMLDialogElement): Animation[] {
  return element
    .getAnimations({ subtree: true })
    .filter((animation) => animation.effect instanceof KeyframeEffect && animation.effect.target === element);
}
</script>

<template>
  <dialog
    ref="dialog"
    tabindex="-1"
    :class="['modal', `modal-${size ?? 'medium'}`]"
    :aria-label="label"
    :data-leaving="leaving || undefined"
    @cancel="onCancel"
    @mousedown="onMousedown"
    @click="onClick"
  >
    <slot v-if="open || leaving || keep" />
  </dialog>
</template>

<style scoped>
.modal {
  padding: 0;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  background: var(--surface);
  color: var(--ink);
  box-shadow: var(--shadow-lg);
  opacity: 0;
  transform: translateY(6px) scale(0.985);
  transition:
    opacity 180ms var(--ease-out),
    transform 180ms var(--ease-out);
}

/* The veil fades with the dialog, both ways. */
.modal::backdrop {
  opacity: 0;
  transition: opacity 180ms var(--ease-out);
}

.modal[open]:not([data-leaving])::backdrop {
  opacity: 1;
}

@starting-style {
  .modal[open]:not([data-leaving])::backdrop {
    opacity: 0;
  }
}

.modal:focus-visible {
  outline: none;
}

.modal[open]:not([data-leaving]) {
  opacity: 1;
  transform: none;
}

@starting-style {
  .modal[open]:not([data-leaving]) {
    opacity: 0;
    transform: translateY(6px) scale(0.985);
  }
}

.modal-small {
  width: min(420px, calc(100vw - 32px));
}

.modal-medium {
  width: min(680px, calc(100vw - 32px));
  margin-top: 10vh;
}

.modal-full {
  width: calc(100vw - 48px);
  height: calc(100vh - 48px);
  max-width: none;
  max-height: none;
  border: 0;
  background: transparent;
  box-shadow: none;
  overflow: visible;
}

/* A sheet along the right edge, full height: the page it opens from stays in sight on its left. It covers half the
   screen, so it takes the time to be seen: gentler curves than the other dialogs, whose steep one plays out in two
   frames. The veil comes slower than the sheet and settles after it, and leaves a little after it. */
.modal-side {
  width: min(640px, calc(100vw - 32px));
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0 0 0 auto;
  border-width: 0 0 0 1px;
  border-radius: 0;
  transform: translateX(32px);
  transition:
    opacity 240ms ease,
    transform 240ms ease;
}

.modal-side[open]:not([data-leaving]) {
  transition:
    opacity 260ms cubic-bezier(0.33, 1, 0.68, 1),
    transform 260ms cubic-bezier(0.33, 1, 0.68, 1);
}

.modal-side::backdrop {
  transition: opacity 300ms ease;
}

.modal-side[open]:not([data-leaving])::backdrop {
  transition: opacity 420ms ease-out;
}

@starting-style {
  .modal-side[open]:not([data-leaving]) {
    transform: translateX(32px);
  }
}

.modal-full::backdrop {
  background: rgb(8 10 11 / 0.94);
  backdrop-filter: none;
}
</style>
