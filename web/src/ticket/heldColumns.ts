import { watch, type Ref } from 'vue';

// The columns of a ticket spread on a large screen scroll together, and one that ends before the others stays in
// view rather than leaving a blank: the comment box at the end of a short timeline, the question beside a long one.
// Each is sticky, held once its end shows, or under the header when it is shorter than the window. How tall it is
// decides which, and CSS cannot tell. Without effect on a ticket on one column, where nothing is sticky.
export function useHeldColumns(
  header: Ref<HTMLElement | undefined>,
  first: Ref<HTMLElement | undefined>,
  second: Ref<HTMLElement | undefined>,
): void {
  watch(
    [header, first, second],
    ([head, ...columns], _, onCleanup) => {
      if (!head) return;
      const shown = columns.filter((column) => column !== undefined);
      const resized = new ResizeObserver(() => shown.forEach((column) => hold(column, head)));
      for (const el of [head, ...shown]) resized.observe(el);
      onCleanup(() => resized.disconnect());
    },
    { flush: 'post', immediate: true },
  );
}

// ------------------------------------------------------------------------------
// MARK: HELPERS
// ------------------------------------------------------------------------------

function hold(column: HTMLElement, header: HTMLElement): void {
  column.style.top = `min(${header.offsetHeight}px, 100vh - ${column.offsetHeight}px - var(--s12))`;
}
