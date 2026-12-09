import { shallowRef, type Directive, type VNode } from 'vue';
import { isOnWay, pointerWay, type Point } from '../lib/pointer-way';
import type { TooltipSide } from '../lib/tooltip-spot';

// The one tooltip of the UI: a single bubble (TooltipLayer, mounted once) that shows for whichever element the
// pointer or the keyboard focus rests on, after a short delay, much quicker than the browser's `title`.
// `v-tooltip="text"` puts it on an element, `v-tooltip:right` on a side of it; AppTooltip, for HTML content;
// showTooltipFor, for elements no template reaches (links in rendered markdown).
// `v-tooltip.interactive` makes a bubble with buttons in it (the actions of an artifact): it stays while the
// pointer goes straight from its target to it, or back, and goes at once when the pointer heads anywhere else.

// Plain text, or a slot of the component that asked: the bubble renders it, with its markup and styles.
export type TooltipContent = string | (() => VNode[]);

export interface ShownTooltip {
  anchor: HTMLElement;
  content: TooltipContent;
  side: TooltipSide;
  interactive: boolean;
}

export const shownTooltip = shallowRef<ShownTooltip | null>(null);

// No value (null, undefined, '') puts no tooltip: `v-tooltip="blocked ? undefined : 'Stop it'"`.
export const vTooltip: Directive<HTMLElement, TooltipContent | null | undefined> = {
  mounted(el, binding) {
    const listeners: Listeners = {
      mouseenter: () => show(el, () => targets.get(el)),
      // Focus inside a target of its own is for that one: its tooltip shows, not this one.
      focusin: (event) => {
        if (targetAround(event.target) === el && el.matches(':focus-visible, :has(:focus-visible)')) {
          show(el, () => targets.get(el));
        }
      },
      mouseleave: (event) => leave(el, event),
      focusout: () => hide(el),
    };
    for (const [event, listener] of Object.entries(listeners)) el.addEventListener(event, listener);
    targets.set(el, {
      content: binding.value || null,
      side: sideOf(binding.arg),
      interactive: binding.modifiers.interactive === true,
      listeners,
    });
  },
  updated(el, binding) {
    const target = targets.get(el);
    if (!target) return;
    target.content = binding.value || null;
    target.side = sideOf(binding.arg);
    target.interactive = binding.modifiers.interactive === true;
    const shown = shownTooltip.value;
    if (shown?.anchor !== el || shown.content === target.content) return;
    if (target.content) shownTooltip.value = { ...shown, content: target.content };
    else hide(el);
  },
  beforeUnmount(el) {
    const target = targets.get(el);
    for (const [event, listener] of Object.entries(target?.listeners ?? {})) el.removeEventListener(event, listener);
    targets.delete(el);
    hide(el);
  },
};

// The same bubble, shown and hidden by hand. Already showing or about to for this anchor, nothing changes.
export function showTooltipFor(anchor: HTMLElement, content: TooltipContent, side: TooltipSide = 'top'): void {
  if (pending?.anchor === anchor || shownTooltip.value?.anchor === anchor) return;
  show(anchor, () => ({ content, side, interactive: false }));
}

export function hideTooltipFor(anchor: HTMLElement): void {
  hide(anchor);
}

// Whatever shows goes, with what was about to: a scroll would leave it behind its target.
export function hideTooltip(): void {
  if (pending) hide(pending.anchor);
  if (shownTooltip.value) hide(shownTooltip.value.anchor);
}

// The element the layer shows every tooltip in: the pointer may cross over to it when it is interactive.
export function setTooltipBubble(element: HTMLElement): void {
  bubble = element;
}

// The pointer left an interactive bubble: it goes, unless the pointer is on its way back to the anchor.
export function leaveTooltipBubble(event: MouseEvent): void {
  const shown = shownTooltip.value;
  if (shown?.interactive) depart(shown.anchor, event, shown.anchor);
}

const DELAY_MS = 120;

interface Listeners {
  mouseenter: () => void;
  focusin: (event: FocusEvent) => void;
  mouseleave: (event: MouseEvent) => void;
  focusout: () => void;
}

interface Target {
  content: TooltipContent | null;
  side: TooltipSide;
  interactive: boolean;
  listeners: Listeners;
}

const targets = new WeakMap<HTMLElement, Target>();
let pending: { anchor: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
let bubble: HTMLElement | null = null;
// Follows the pointer on its way between an interactive bubble and its anchor.
let follower: ((event: PointerEvent) => void) | null = null;

// What to show is read once the delay is over: it may have changed meanwhile. Shown already, it stays as it is.
function show(anchor: HTMLElement, read: () => Omit<Target, 'listeners'> | undefined): void {
  if (shownTooltip.value?.anchor === anchor) return;
  if (pending) clearTimeout(pending.timer);
  const timer = setTimeout(() => {
    pending = null;
    const target = read();
    if (target?.content && anchor.isConnected) {
      stopFollowing();
      shownTooltip.value = { anchor, content: target.content, side: target.side, interactive: target.interactive };
    }
  }, DELAY_MS);
  pending = { anchor, timer };
}

// An interactive bubble stays while the pointer heads for it, any other tooltip goes at once. Back on a target
// around this one, the pointer never left it and it hears no mouseenter: its tooltip shows again all the same.
function leave(anchor: HTMLElement, event: MouseEvent): void {
  const shown = shownTooltip.value;
  if (shown?.anchor === anchor && shown.interactive && bubble) return depart(anchor, event, bubble);
  hide(anchor);
  const around = targetAround(event.relatedTarget);
  if (around?.contains(anchor)) show(around, () => targets.get(around));
}

// The pointer left the anchor or its bubble, for `destination`, the other one: on it already, nothing to do.
// Anywhere else, the bubble stays only while the pointer keeps on the way there, and goes at its first step off it.
function depart(anchor: HTMLElement, event: MouseEvent, destination: HTMLElement): void {
  const to = event.relatedTarget;
  if (to instanceof Node && destination.contains(to)) return;
  if (!to) return hide(anchor); // out of the window
  const way = pointerWay({ x: event.clientX, y: event.clientY }, destination.getBoundingClientRect());
  follow(anchor, way);
}

function follow(anchor: HTMLElement, way: Point[]): void {
  stopFollowing();
  follower = (event) => {
    const on = event.target;
    if (shownTooltip.value?.anchor !== anchor) return stopFollowing();
    if (on instanceof Node && (anchor.contains(on) || bubble?.contains(on))) return stopFollowing();
    if (!isOnWay({ x: event.clientX, y: event.clientY }, way)) hide(anchor);
  };
  window.addEventListener('pointermove', follower, { capture: true, passive: true });
}

function stopFollowing(): void {
  if (!follower) return;
  window.removeEventListener('pointermove', follower, { capture: true });
  follower = null;
}

// Hides the tooltip of this anchor only: the pointer may have moved on to the next one already.
function hide(anchor: HTMLElement): void {
  if (pending?.anchor === anchor) {
    clearTimeout(pending.timer);
    pending = null;
  }
  if (shownTooltip.value?.anchor !== anchor) return;
  shownTooltip.value = null;
  stopFollowing();
}

// The innermost element with a tooltip that holds `node`: the one its pointer or focus is for.
function targetAround(node: EventTarget | null): HTMLElement | null {
  for (let el = node instanceof Element ? node : null; el; el = el.parentElement) {
    if (el instanceof HTMLElement && targets.has(el)) return el;
  }
  return null;
}

function sideOf(arg: string | undefined): TooltipSide {
  return arg === 'bottom' || arg === 'left' || arg === 'right' ? arg : 'top';
}
