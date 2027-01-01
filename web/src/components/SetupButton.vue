<script setup lang="ts">
import { FolderOpen, SquareTerminal } from 'lucide-vue-next';
import type { ListedApp } from '../../../src/core/types';
import type { SetupHelp } from '../composables/appSetup';

// Takes the owner to what is left before an agent can start in the app: a terminal, or the form of the app.
defineProps<{ app: ListedApp; help: SetupHelp }>();
</script>

<template>
  <button v-if="help.action.value" type="button" class="btn btn-sm" :disabled="help.busy.value" @click="help.act()">
    <SquareTerminal v-if="app.setup?.left === 'trust'" />
    <FolderOpen v-else />
    {{ help.action.value }}
  </button>
</template>
