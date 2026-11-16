<script setup lang="ts">
import { CircleAlert, Info, X } from 'lucide-vue-next';
import { dismissToast, toasts } from '../composables/toast';
</script>

<template>
  <TransitionGroup tag="div" name="toast" class="toasts" aria-live="polite">
    <div v-for="toast in toasts" :key="toast.id" :class="['toast', toast.tone, { linked: toast.to }]" role="status">
      <CircleAlert v-if="toast.tone === 'error'" class="icon" />
      <Info v-else class="icon" />
      <RouterLink v-if="toast.to" :to="toast.to" class="message link" @click="dismissToast(toast.id)">
        {{ toast.message }}
      </RouterLink>
      <p v-else class="message">{{ toast.message }}</p>
      <button
        type="button"
        class="dismiss btn btn-ghost btn-sm btn-icon"
        aria-label="Dismiss"
        @click="dismissToast(toast.id)"
      >
        <X />
      </button>
    </div>
  </TransitionGroup>
</template>

<style scoped>
/* Top center of the page, beside the sidebar. The newest toast sits on top and pushes the others down.
   The band lets clicks through, only the toasts take them. */
.toasts {
  position: fixed;
  top: var(--s4);
  right: 0;
  left: var(--sidebar-width);
  z-index: 10;
  display: flex;
  flex-direction: column-reverse;
  align-items: center;
  gap: var(--s2);
  pointer-events: none;
}

.toast {
  position: relative;
  width: min(400px, calc(100% - 40px));
  pointer-events: auto;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 8px 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface);
  box-shadow: var(--shadow-lg);
  font-size: var(--text-md);
}

.message {
  flex: 1;
  padding-top: 3px;
}

.link {
  color: inherit;
}

.link:focus-visible {
  outline: none;
}

/* Stretched link: the whole toast opens the page, the dismiss button sits above it. */
.link::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
}

.linked {
  transition:
    border-color 120ms var(--ease-out),
    background-color 120ms var(--ease-out);
}

.linked:hover,
.linked:has(.link:focus-visible) {
  border-color: var(--line-strong);
  background: color-mix(in srgb, var(--ink) 4%, var(--surface));
}

.linked:has(.link:focus-visible) {
  box-shadow:
    var(--shadow-lg),
    0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
}

.dismiss {
  position: relative;
  z-index: 1;
}

.icon {
  flex: none;
  width: 16px;
  height: 16px;
  margin-top: 5px;
  color: var(--ink-3);
}

.error .icon {
  color: var(--red);
}

.toast-enter-active,
.toast-leave-active,
.toast-move {
  transition:
    opacity 200ms var(--ease-out),
    transform 200ms var(--ease-out);
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
</style>
