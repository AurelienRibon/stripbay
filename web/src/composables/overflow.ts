import { onMounted, onScopeDispose, ref, type Ref } from 'vue';

// Whether a box clamped to its first lines holds more than it shows. Measured while clamped only: once `expanded`,
// the answer stays, so the button that folds it back does too.
export function useOverflow(box: Ref<HTMLElement | undefined>, expanded: Ref<boolean>): Ref<boolean> {
  const overflows = ref(false);

  function measure(): void {
    const el = box.value;
    if (el && !expanded.value) overflows.value = el.scrollHeight > el.clientHeight + 1;
  }

  const observer = new ResizeObserver(measure);
  onMounted(() => box.value && observer.observe(box.value));
  onScopeDispose(() => observer.disconnect());
  return overflows;
}
