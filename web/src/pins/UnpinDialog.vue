<script setup lang="ts">
import ConfirmDialog from '../components/ConfirmDialog.vue';

// Unpinning deletes the copy on the page of the app: it says whether the original is still somewhere.
defineProps<{
  open: boolean;
  title: string; // what is unpinned, as the owner knows it
  appName: string;
  original: string | null; // the ticket that holds the original, null once it is deleted
  busy: boolean;
}>();
const emit = defineEmits<{ confirm: []; cancel: [] }>();
</script>

<template>
  <ConfirmDialog
    :open="open"
    :title="`Unpin from ${appName}?`"
    confirm-label="Unpin"
    :busy="busy"
    @confirm="emit('confirm')"
    @cancel="emit('cancel')"
  >
    <template v-if="original">
      <strong>{{ title }}</strong> leaves the page of {{ appName }}, and its copy is deleted. The original stays in
      {{ original }}.
    </template>
    <template v-else>
      <strong>{{ title }}</strong> leaves the page of {{ appName }} and is deleted for good: its ticket is gone, this
      copy was the last one.
    </template>
  </ConfirmDialog>
</template>
