<template>
  <!-- The mark of Stripbay, the same everywhere: a bay in the brand color holding three strips, the middle one
       pulled out. The favicon and the icon of Stripbay.app (notifier.swift) draw the same. -->
  <svg class="brand-mark" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
    <rect width="20" height="20" rx="5.5" class="bay" />
    <rect x="3.4" y="4.1" width="9.8" height="3.2" rx="1.3" class="strip" />
    <rect x="6.8" y="8.4" width="9.8" height="3.2" rx="1.3" class="strip" />
    <rect x="3.4" y="12.7" width="9.8" height="3.2" rx="1.3" class="strip" />
  </svg>
</template>

<style scoped>
.brand-mark {
  flex: none;
}

.bay {
  fill: var(--brand);
}

.strip {
  fill: var(--on-brand);
}
</style>
