<script setup lang="ts">
import StateMessage from '../components/StateMessage.vue';
</script>

<template>
  <div class="page">
    <StateMessage title="Nothing lives at this address">
      Pages are <code>/</code>, <code>/a/&lt;app&gt;</code> and <code>/t/&lt;ticket id&gt;</code>.
      <RouterLink to="/" class="btn btn-sm">Go to the overview</RouterLink>
    </StateMessage>
  </div>
</template>

<style scoped>
.page {
  max-width: 720px;
  padding: var(--s10);
}

.btn {
  display: flex;
  width: fit-content;
}
</style>
