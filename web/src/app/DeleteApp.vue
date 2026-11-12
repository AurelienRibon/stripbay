<script setup lang="ts">
import { Trash2 } from 'lucide-vue-next';
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import type { App } from '../../../src/core/types';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { requestRefresh } from '../composables/live';
import { attempt } from '../composables/toast';
import { deleteApp } from '../lib/api';

// Removes an app that has no tickets, after a confirmation. The server refuses any other app.
const props = defineProps<{ app: App }>();

const router = useRouter();
const confirming = ref(false);
const deleting = ref(false);

async function remove(): Promise<void> {
  deleting.value = true;
  const done = await attempt(() => deleteApp(props.app.key));
  deleting.value = false;
  if (!done) return;
  confirming.value = false;
  await router.push('/');
  requestRefresh();
}
</script>

<template>
  <button type="button" class="btn btn-ghost btn-sm" @click="confirming = true">
    <Trash2 />
    Delete app
  </button>

  <ConfirmDialog
    :open="confirming"
    :title="`Delete ${app.name}?`"
    confirm-label="Delete app"
    :busy="deleting"
    @confirm="remove"
    @cancel="confirming = false"
  >
    It has no tickets, so nothing else goes with it. This cannot be undone.
  </ConfirmDialog>
</template>
