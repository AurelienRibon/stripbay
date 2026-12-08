<template>
  <!-- A stripbay tag: a card with a punched hole and two journal lines. -->
  <svg class="brand-mark" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
    <rect x="2" y="2" width="16" height="16" rx="4.5" class="card" />
    <circle cx="6.6" cy="6.6" r="1.5" class="hole" />
    <path d="M6 11.2 H14 M6 14.2 H11" class="lines" />
  </svg>
</template>

<style scoped>
.brand-mark {
  flex: none;
}

.card {
  fill: var(--ink);
}

.hole {
  fill: var(--chrome);
}

.lines {
  stroke: var(--chrome);
  stroke-width: 1.6;
  stroke-linecap: round;
}
</style>
