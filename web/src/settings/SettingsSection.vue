<script setup lang="ts">
// One part of a settings box: its title and what it does, then its controls. The parts of a box are split by a line
// across the whole box.
defineProps<{ title: string }>();
</script>

<template>
  <section class="section">
    <header>
      <h3>{{ title }}</h3>
      <p><slot name="description" /></p>
    </header>
    <slot />
  </section>
</template>

<style scoped>
.section {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  margin-inline: calc(-1 * var(--s6));
  padding: var(--s5) var(--s6) 0;
  border-top: 1px solid var(--line);
}

h3 {
  font-size: var(--text-lg);
  font-weight: 600;
}

p {
  margin-top: 2px;
  color: var(--ink-3);
  font-size: var(--text-sm);
  line-height: 1.5;
}

p :slotted(code) {
  padding: 0.1em 0.35em;
  border-radius: var(--radius-xs);
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  font-size: 0.86em;
}
</style>
