<script setup lang="ts">
import { Eye, EyeOff } from 'lucide-vue-next';
import { computed } from 'vue';
import { hidePrivate, setHidePrivate } from '../composables/privacy';

const label = computed(() => (hidePrivate.value ? 'Show private apps' : 'Hide private apps'));
</script>

<template>
  <div class="segmented">
    <button type="button" :title="label" :aria-label="label" @click="setHidePrivate(!hidePrivate)">
      <EyeOff v-if="hidePrivate" />
      <Eye v-else />
    </button>
  </div>
</template>

<style scoped>
.segmented button {
  padding: 0 8px;
}
</style>
