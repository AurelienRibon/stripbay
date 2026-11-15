import { onMounted, onScopeDispose, ref, watch, type Ref } from 'vue';

// Whether a text field gets a row of its own above its controls, rather than sharing one with them. It shares it
// while its text fits on one line there, and leaves as soon as it does not (a new line, a longer line): a long text,
// often dictated, then has the whole width instead of a column left of the controls. The text is measured against
// the room it would have beside them, the same in both layouts, so the layout never flips back and forth.
// The field and the controls are siblings, side by side in a container that spaces them with its column gap.
export function useStacked(
  text: Ref<string>,
  field: Ref<HTMLTextAreaElement | undefined>,
  controls: Ref<HTMLElement | undefined>,
): Ref<boolean> {
  const stacked = ref(false);

  function update(): void {
    const [input, buttons] = [field.value, controls.value];
    stacked.value = text.value.includes('\n') || Boolean(input && buttons && !fitsBeside(text.value, input, buttons));
  }

  watch(text, update);
  // The container resizes with the window, and the controls with what they show (a recording clock, a type picked).
  const observer = new ResizeObserver(update);
  onMounted(() => {
    const container = field.value?.parentElement;
    if (container) observer.observe(container);
    if (controls.value) observer.observe(controls.value);
  });
  onScopeDispose(() => observer.disconnect());

  return stacked;
}

function fitsBeside(text: string, field: HTMLTextAreaElement, controls: HTMLElement): boolean {
  const container = field.parentElement;
  if (!text || !container) return true;
  const box = getComputedStyle(container);
  const own = getComputedStyle(field);
  const room =
    container.clientWidth -
    px(box.paddingLeft) -
    px(box.paddingRight) -
    px(box.columnGap) -
    controls.offsetWidth -
    px(own.paddingLeft) -
    px(own.paddingRight);
  return textWidth(text, own) <= room;
}

let canvas: CanvasRenderingContext2D | null = null;

function textWidth(text: string, style: CSSStyleDeclaration): number {
  canvas ??= document.createElement('canvas').getContext('2d');
  if (!canvas) return 0;
  canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return canvas.measureText(text).width;
}

function px(value: string): number {
  return parseFloat(value) || 0;
}
