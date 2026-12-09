<script setup lang="ts">
// One part of a settings box: its title and what it does, then its controls. A single control (a switch, a button)
// takes the end of that line instead. The parts of a box are split by a line across the whole box.
defineProps<{ title: string }>();
</script>

<template>
  <section class="section">
    <header>
      <div>
        <h3>{{ title }}</h3>
        <p><slot name="description" /></p>
      </div>
      <slot name="control" />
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

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--s4);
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
  text-wrap: pretty;
}

p :slotted(code) {
  padding: 0.1em 0.35em;
  border-radius: var(--radius-xs);
  background: color-mix(in srgb, var(--ink) 7%, transparent);
  font-size: 0.86em;
}
</style>
