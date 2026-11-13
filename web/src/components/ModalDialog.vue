<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';

// A native modal <dialog>: top layer, focus trap and Esc for free. Esc and a click on the backdrop
// ask the owner to close (`close`), which keeps the open state in one place (the URL, usually). A click
// counts on the backdrop only when it also started there: a text selection released outside does not.
// `keep` leaves the content mounted while closed, so what was typed in it survives a close.
const props = defineProps<{
  open: boolean;
  label: string;
  size?: 'small' | 'medium' | 'full' | 'side';
  keep?: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const dialog = ref<HTMLDialogElement>();

onMounted(sync);
watch(() => props.open, sync, { flush: 'post' });

function sync(): void {
  const element = dialog.value;
  if (!element) return;
  if (props.open && !element.open) {
    element.showModal();
    element.focus(); // rather than the first button: no stray focus ring, keys still reach the dialog
  } else if (!props.open && element.open) element.close();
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
</script>

<template>
  <dialog
    ref="dialog"
    tabindex="-1"
    :class="['modal', `modal-${size ?? 'medium'}`]"
    :aria-label="label"
    @cancel="onCancel"
    @mousedown="onMousedown"
    @click="onClick"
  >
    <slot v-if="open || keep" />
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
    transform 180ms var(--ease-out),
    display 180ms allow-discrete,
    overlay 180ms allow-discrete;
}

/* The veil fades with the dialog, both ways: without it, it would vanish only once the close ends. */
.modal::backdrop {
  opacity: 0;
  transition:
    opacity 180ms var(--ease-out),
    display 180ms allow-discrete,
    overlay 180ms allow-discrete;
}

.modal[open]::backdrop {
  opacity: 1;
}

@starting-style {
  .modal[open]::backdrop {
    opacity: 0;
  }
}

.modal:focus-visible {
  outline: none;
}

.modal[open] {
  opacity: 1;
  transform: none;
}

@starting-style {
  .modal[open] {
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

/* A sheet along the right edge, full height: the page it opens from stays in sight on its left. */
.modal-side {
  width: min(640px, calc(100vw - 32px));
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0 0 0 auto;
  border-width: 0 0 0 1px;
  border-radius: 0;
  transform: translateX(32px);
}

@starting-style {
  .modal-side[open] {
    transform: translateX(32px);
  }
}

.modal-full::backdrop {
  background: rgb(8 10 11 / 0.94);
  backdrop-filter: none;
}
</style>
