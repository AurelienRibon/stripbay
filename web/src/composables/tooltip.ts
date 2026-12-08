import { shallowRef, type Directive, type VNode } from 'vue';
import type { TooltipSide } from '../lib/tooltip-spot';

// The one tooltip of the UI: a single bubble (TooltipLayer, mounted once) that shows for whichever element the
// pointer or the keyboard focus rests on, after a short delay, much quicker than the browser's `title`.
// `v-tooltip="text"` puts it on an element, `v-tooltip:right` on a side of it; AppTooltip, for HTML content;
// showTooltipFor, for elements no template reaches (links in rendered markdown).

// Plain text, or a slot of the component that asked: the bubble renders it, with its markup and styles.
export type TooltipContent = string | (() => VNode[]);

export interface ShownTooltip {
  anchor: HTMLElement;
  content: TooltipContent;
  side: TooltipSide;
}

export const shownTooltip = shallowRef<ShownTooltip | null>(null);

// Where the bubble landed once placed, the side asked for or another one with room: the Finder tip of the same
// anchor keeps off it.
export const placedTooltip = shallowRef<{ anchor: HTMLElement; side: TooltipSide } | null>(null);

// No value (null, undefined, '') puts no tooltip: `v-tooltip="blocked ? undefined : 'Stop it'"`.
export const vTooltip: Directive<HTMLElement, TooltipContent | null | undefined> = {
  mounted(el, binding) {
    const listeners: Listeners = {
      mouseenter: () => show(el, () => targets.get(el)),
      focusin: () => {
        if (el.matches(':focus-visible, :has(:focus-visible)')) show(el, () => targets.get(el));
      },
      mouseleave: () => hide(el),
      focusout: () => hide(el),
    };
    for (const [event, listener] of Object.entries(listeners)) el.addEventListener(event, listener);
    targets.set(el, { content: binding.value || null, side: sideOf(binding.arg), listeners });
  },
  updated(el, binding) {
    const target = targets.get(el);
    if (!target) return;
    target.content = binding.value || null;
    target.side = sideOf(binding.arg);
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
  show(anchor, () => ({ content, side }));
}

export function hideTooltipFor(anchor: HTMLElement): void {
  hide(anchor);
}

// Whatever shows goes, with what was about to: a scroll would leave it behind its target.
export function hideTooltip(): void {
  if (pending) hide(pending.anchor);
  if (shownTooltip.value) hide(shownTooltip.value.anchor);
}

const DELAY_MS = 120;

type Listeners = Record<'mouseenter' | 'focusin' | 'mouseleave' | 'focusout', () => void>;

interface Target {
  content: TooltipContent | null;
  side: TooltipSide;
  listeners: Listeners;
}

const targets = new WeakMap<HTMLElement, Target>();
let pending: { anchor: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;

// What to show is read once the delay is over: it may have changed meanwhile.
function show(anchor: HTMLElement, read: () => Pick<Target, 'content' | 'side'> | undefined): void {
  if (pending) clearTimeout(pending.timer);
  const timer = setTimeout(() => {
    pending = null;
    const target = read();
    if (target?.content && anchor.isConnected) {
      shownTooltip.value = { anchor, content: target.content, side: target.side };
    }
  }, DELAY_MS);
  pending = { anchor, timer };
}

// Hides the tooltip of this anchor only: the pointer may have moved on to the next one already.
function hide(anchor: HTMLElement): void {
  if (pending?.anchor === anchor) {
    clearTimeout(pending.timer);
    pending = null;
  }
  if (shownTooltip.value?.anchor === anchor) shownTooltip.value = null;
}

function sideOf(arg: string | undefined): TooltipSide {
  return arg === 'bottom' || arg === 'left' || arg === 'right' ? arg : 'top';
}
