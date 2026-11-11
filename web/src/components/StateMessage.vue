<script setup lang="ts">
// Empty and error states: what is going on, and what to do about it (the default slot).
defineProps<{ title: string; tone?: 'error' }>();
</script>

<template>
  <div :class="['state', tone]" :role="tone === 'error' ? 'alert' : undefined">
    <p class="title">{{ title }}</p>
    <div class="body"><slot /></div>
  </div>
</template>

<style scoped>
.state {
  padding: var(--s6) var(--s6);
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius-md);
  color: var(--ink-2);
}

.title {
  color: var(--ink);
  font-weight: 600;
}

.error {
  border-style: solid;
  border-color: color-mix(in srgb, var(--red) 30%, transparent);
  background: var(--red-soft);
}

.error .title {
  color: var(--red);
}

.body {
  margin-top: 4px;
  max-width: 64ch;
  font-size: var(--text-md);
  line-height: 1.55;
}

.body:empty {
  display: none;
}

.body :deep(code) {
  padding: 1px 5px;
  border-radius: var(--radius-xs);
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  font-size: 0.86em;
  white-space: nowrap;
}

.body :deep(.btn) {
  margin-top: var(--s3);
}
</style>
