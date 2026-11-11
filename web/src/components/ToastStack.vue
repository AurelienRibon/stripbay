<script setup lang="ts">
import { CircleAlert, Info, X } from 'lucide-vue-next';
import { dismissToast, toasts } from '../composables/toast';
</script>

<template>
  <TransitionGroup tag="div" name="toast" class="toasts" aria-live="polite">
    <div v-for="toast in toasts" :key="toast.id" :class="['toast', toast.tone]" role="status">
      <CircleAlert v-if="toast.tone === 'error'" class="icon" />
      <Info v-else class="icon" />
      <p>{{ toast.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm btn-icon" aria-label="Dismiss" @click="dismissToast(toast.id)">
        <X />
      </button>
    </div>
  </TransitionGroup>
</template>

<style scoped>
.toasts {
  position: fixed;
  right: var(--s5);
  bottom: var(--s5);
  z-index: 10;
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  width: min(400px, calc(100vw - 40px));
}

.toast {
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

.toast p {
  flex: 1;
  padding-top: 3px;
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
.toast-leave-active {
  transition:
    opacity 200ms var(--ease-out),
    transform 200ms var(--ease-out);
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
