import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { confine, FIT, zoomAround, zoomLimits, type Frame, type Point, type View, type ZoomLimits } from '../lib/zoom';

// Pinch to zoom on the image of the media viewer, around the pointer, as on a trackpad: WebKit (Stripbay.app, Safari)
// sends a pinch as gesture events, Chromium and Firefox as wheel events with Ctrl held. Zoomed in, a two-finger
// scroll or a drag moves the image. A double click zooms in on its point, or back to fit. Pinched out past fit, the
// image glides back to it. Another image starts at fit.
export interface Zoom {
  transform: Readonly<Ref<string>>;
  zoomed: Readonly<Ref<boolean>>;
  dragging: Readonly<Ref<boolean>>;
  gliding: Readonly<Ref<boolean>>; // the image glides to its next view rather than following a finger
  dragged: () => boolean; // the last press moved the image: the click that ends it is not one
}

// What WebKit sends for a pinch: `scale` starts at 1, `clientX` and `clientY` stay where the pointer is.
declare global {
  interface GestureEvent extends UIEvent {
    readonly scale: number;
    readonly clientX: number;
    readonly clientY: number;
  }
  interface HTMLElementEventMap {
    gesturestart: GestureEvent;
    gesturechange: GestureEvent;
    gestureend: GestureEvent;
  }
}

const PINCH_FLOOR = 0.75; // how far a pinch shrinks the image under fit, before it glides back
const SNAP = 1.05; // let go under this scale, the image glides back to fit
const WHEEL_PINCH_END_MS = 150; // a pinch made of wheel events has no end: this long without one ends it
const DRAG_SLOP = 4; // px the pointer moves before a press drags the image rather than clicks

export function useZoom(stage: Ref<HTMLElement | undefined>, image: Ref<HTMLImageElement | undefined>): Zoom {
  const view = shallowRef<View>(FIT);
  const gliding = ref(false);
  const dragging = ref(false);
  const zoomed = computed(() => view.value.scale > 1);
  const transform = computed(() => `translate(${view.value.x}px, ${view.value.y}px) scale(${view.value.scale})`);
  let pinchFrom: number | null = null; // the scale a gesture pinch started at
  let wheelPinchEnd: ReturnType<typeof setTimeout> | undefined;
  let press: Press | null = null;
  let moved = false;

  watch(image, () => {
    press = null;
    pinchFrom = null;
    show(FIT);
  });
  watch(stage, (el, _, onCleanup) => {
    if (!el) return;
    const listening = new AbortController();
    const options = { signal: listening.signal, passive: false };
    el.addEventListener('gesturestart', onGestureStart, options);
    el.addEventListener('gesturechange', onGestureChange, options);
    el.addEventListener('gestureend', onGestureEnd, options);
    el.addEventListener('wheel', onWheel, options);
    el.addEventListener('pointerdown', onPointerDown, options);
    el.addEventListener('pointermove', onPointerMove, options);
    el.addEventListener('pointerup', onPointerEnd, options);
    el.addEventListener('pointercancel', onPointerEnd, options);
    el.addEventListener('dblclick', onDoubleClick, options);
    const resizes = new ResizeObserver(keepInside);
    resizes.observe(el);
    onCleanup(() => {
      listening.abort();
      resizes.disconnect();
    });
  });
  onScopeDispose(() => clearTimeout(wheelPinchEnd));

  function show(next: View, glide = false): void {
    gliding.value = glide;
    view.value = next;
  }

  function onGestureStart(event: GestureEvent): void {
    if (!measure()) return;
    event.preventDefault();
    pinchFrom = view.value.scale;
  }

  function onGestureChange(event: GestureEvent): void {
    const measures = measure();
    if (!measures || pinchFrom === null) return;
    event.preventDefault();
    pinch(pinchFrom * event.scale, focusOf(event, measures), measures);
  }

  function onGestureEnd(event: GestureEvent): void {
    if (pinchFrom === null) return;
    event.preventDefault();
    pinchFrom = null;
    letGo();
  }

  // Ctrl held: a pinch, which WebKit sends as gestures instead. Otherwise a scroll, which moves a zoomed image.
  function onWheel(event: WheelEvent): void {
    const measures = event.ctrlKey || zoomed.value ? measure() : null;
    if (!measures) return;
    event.preventDefault();
    const [dx, dy] = wheelPixels(event);
    if (event.ctrlKey) wheelPinch(dy, focusOf(event, measures), measures);
    else pan(-dx, -dy, measures);
  }

  // Chromium makes a step of a pinch by `scale` a wheel of -100 ln(scale). Capped: a mouse wheel goes in big steps.
  function wheelPinch(delta: number, focus: Point, measures: Measures): void {
    if (pinchFrom !== null) return;
    pinch(view.value.scale * Math.exp(-Math.min(25, Math.max(-25, delta)) / 100), focus, measures);
    clearTimeout(wheelPinchEnd);
    wheelPinchEnd = setTimeout(letGo, WHEEL_PINCH_END_MS);
  }

  function pinch(scale: number, focus: Point, { frame, limits }: Measures): void {
    const bounded = Math.min(limits.max, Math.max(PINCH_FLOOR, scale));
    show(confine(zoomAround(view.value, bounded, focus, frame), frame));
  }

  function pan(dx: number, dy: number, { frame }: Measures): void {
    show(confine({ ...view.value, x: view.value.x + dx, y: view.value.y + dy }, frame));
  }

  function letGo(): void {
    if (view.value.scale < SNAP) show(FIT, true);
  }

  // A window resized under a zoomed image: its edges stay out of the stage.
  function keepInside(): void {
    const measures = zoomed.value ? measure() : null;
    if (measures) show(confine(view.value, measures.frame));
  }

  function onPointerDown(event: PointerEvent): void {
    moved = false;
    if (!zoomed.value || event.button !== 0 || isControl(event.target)) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY };
  }

  // Under the slop, the press may still be a click: the pointer is only taken past it.
  function onPointerMove(event: PointerEvent): void {
    const measures = press?.id === event.pointerId ? measure() : null;
    if (!press || !measures) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!moved) {
      if (Math.hypot(dx, dy) < DRAG_SLOP) return;
      moved = true;
      dragging.value = true;
      stage.value?.setPointerCapture(event.pointerId);
    }
    press = { ...press, x: event.clientX, y: event.clientY };
    pan(dx, dy, measures);
  }

  function onPointerEnd(event: PointerEvent): void {
    if (event.pointerId !== press?.id) return;
    press = null;
    dragging.value = false;
  }

  function onDoubleClick(event: MouseEvent): void {
    const measures = measure();
    if (!measures || isControl(event.target)) return;
    if (zoomed.value) show(FIT, true);
    else if (event.target === image.value) {
      const { frame, limits } = measures;
      show(confine(zoomAround(FIT, limits.closeUp, focusOf(event, measures), frame), frame), true);
    }
  }

  // Where the image sits unzoomed, how far it zooms, and where the stage is in the window: null without an image.
  function measure(): Measures | null {
    const el = stage.value;
    const img = image.value;
    if (!el || !img?.offsetWidth) return null;
    const box = { left: img.offsetLeft, top: img.offsetTop, width: img.offsetWidth, height: img.offsetHeight };
    const { left, top } = el.getBoundingClientRect();
    return {
      frame: { width: el.clientWidth, height: el.clientHeight, box },
      limits: zoomLimits(img.naturalWidth, box.width, devicePixelRatio),
      origin: { x: left, y: top },
    };
  }

  return { transform, zoomed, dragging, gliding, dragged: () => moved };
}

interface Measures {
  frame: Frame;
  limits: ZoomLimits;
  origin: Point;
}

// A press that may drag the image: the pointer, and where it was at the last move.
interface Press {
  id: number;
  x: number;
  y: number;
}

function focusOf(event: { clientX: number; clientY: number }, { origin }: Measures): Point {
  return { x: event.clientX - origin.x, y: event.clientY - origin.y };
}

function wheelPixels(event: WheelEvent): [number, number] {
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
  return [event.deltaX * unit, event.deltaY * unit];
}

// The buttons over the stage keep their clicks.
function isControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, a') !== null;
}
