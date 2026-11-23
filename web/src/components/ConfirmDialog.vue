<script setup lang="ts">
import ModalDialog from './ModalDialog.vue';

// Asks before an action that is hard to take back. The confirm button names the action, the options slot holds
// choices that go with it.
defineProps<{ open: boolean; title: string; confirmLabel: string; busy?: boolean }>();
const emit = defineEmits<{ confirm: []; cancel: [] }>();
</script>

<template>
  <ModalDialog :open="open" :label="title" size="small" @close="emit('cancel')">
    <div class="confirm">
      <h2>{{ title }}</h2>
      <p><slot /></p>
      <slot name="options" />
      <footer>
        <button type="button" class="btn btn-ghost" @click="emit('cancel')">Cancel</button>
        <button type="button" class="btn btn-primary btn-danger" :disabled="busy" @click="emit('confirm')">
          {{ confirmLabel }}
        </button>
      </footer>
    </div>
  </ModalDialog>
</template>

<style scoped>
.confirm {
  padding: var(--s5) var(--s6);
}

h2 {
  font-size: var(--text-xl);
}

p {
  margin-top: var(--s2);
  color: var(--ink-2);
}

footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--s2);
  margin-top: var(--s5);
}
</style>
