<script setup lang="ts">
import { ArrowDownToLine } from 'lucide-vue-next';
import { onBeforeUnmount, onMounted, ref } from 'vue';

// Takes the owner down to where the ticket ends: its latest entries and the comment box. It fades away once
// there. ⌘↓ does the same natively, the button teaches it, as Back teaches Esc.
const atEnd = useAtPageEnd();

function goToEnd(): void {
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
}

// Within this distance of the end of the page, the comment box shows: nothing left to go down to.
const END_WITHIN_PX = 160;

// Follows the scroll, the window size and the page height, which grows with the timeline.
function useAtPageEnd() {
  const atEnd = ref(true);
  const resized = new ResizeObserver(update);

  function update(): void {
    const page = document.documentElement;
    atEnd.value = page.scrollHeight - page.clientHeight - window.scrollY < END_WITHIN_PX;
  }

  onMounted(() => {
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    resized.observe(document.body);
    update();
  });
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
    resized.disconnect();
  });
  return atEnd;
}
</script>

<template>
  <button
    type="button"
    :class="['btn btn-sm btn-ghost latest', { away: atEnd }]"
    aria-keyshortcuts="Meta+ArrowDown"
    @click="goToEnd"
  >
    <ArrowDownToLine />
    Latest
    <kbd>⌘↓</kbd>
  </button>
</template>

<style scoped>
/* Quieter than Back, its mirror on the other end of the line. */
.latest {
  padding-right: 4px;
  color: var(--ink-3);
  transition:
    background-color 150ms var(--ease-out),
    color 150ms var(--ease-out),
    opacity 0.2s var(--ease-out),
    visibility 0.2s;
}

.latest:hover {
  color: var(--ink);
}

/* Hidden, it leaves the tab order too once faded. */
.away {
  opacity: 0;
  visibility: hidden;
}
</style>
