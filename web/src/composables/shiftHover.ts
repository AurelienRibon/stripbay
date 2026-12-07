import { onBeforeUnmount, ref, type Ref } from 'vue';

// Whether Shift is held while the pointer rests on an element: a control shows what its Shift-click does before the
// click. `hover` goes on the element, or on a wrapper for a disabled control, which gets no pointer events. The
// keyboard is only listened to while the pointer is there.
export interface ShiftHover {
  shifted: Ref<boolean>;
  hover: {
    pointerenter: (event: PointerEvent) => void;
    pointermove: (event: PointerEvent) => void;
    pointerleave: () => void;
  };
}

export function useShiftHover(): ShiftHover {
  const shifted = ref(false);
  const follow = (event: KeyboardEvent | PointerEvent): void => {
    shifted.value = event.shiftKey;
  };
  const release = (): void => {
    shifted.value = false;
  };
  const stopListening = (): void => {
    window.removeEventListener('keydown', follow);
    window.removeEventListener('keyup', follow);
    window.removeEventListener('blur', release);
  };

  onBeforeUnmount(stopListening);
  return {
    shifted,
    hover: {
      pointerenter: (event) => {
        follow(event);
        window.addEventListener('keydown', follow);
        window.addEventListener('keyup', follow);
        window.addEventListener('blur', release);
      },
      pointermove: follow,
      pointerleave: () => {
        release();
        stopListening();
      },
    },
  };
}
