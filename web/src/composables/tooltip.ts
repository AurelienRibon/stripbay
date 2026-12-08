import { shallowRef, type Directive, type VNode } from 'vue';
import type { TooltipSide } from '../lib/tooltip-spot';

// The one tooltip of the UI: a single bubble (TooltipLayer, mounted once) that shows for whichever element the
// pointer or the keyboard focus rests on, after a short delay, much quicker than the browser's `title`.
// `v-tooltip="text"` puts it on an element, `v-tooltip:right` on a side of it; AppTooltip, for HTML content;
// showTooltipFor, for elements no template reaches (links in rendered markdown).
// `v-tooltip.interactive` makes a bubble with buttons in it (the actions of an artifact): it stays while the
// pointer crosses over to it, and goes a moment after the pointer left both.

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
      focusin: () => {
        if (el.matches(':focus-visible, :has(:focus-visible)')) show(el, () => targets.get(el));
      },
      mouseleave: () => leave(el),
      focusout: () => leave(el),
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

// The pointer is on an interactive bubble: it stays. Gone from it, the bubble goes a moment later, unless the
// pointer is back on it or on its anchor.
export function holdTooltip(): void {
  held = true;
}

export function releaseTooltip(): void {
  held = false;
  if (shownTooltip.value) leave(shownTooltip.value.anchor);
}

const DELAY_MS = 120;
const GRACE_MS = 300; // for the pointer to cross from the anchor to an interactive bubble

type Listeners = Record<'mouseenter' | 'focusin' | 'mouseleave' | 'focusout', () => void>;

interface Target {
  content: TooltipContent | null;
  side: TooltipSide;
  interactive: boolean;
  listeners: Listeners;
}

const targets = new WeakMap<HTMLElement, Target>();
let pending: { anchor: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
let grace: ReturnType<typeof setTimeout> | null = null;
let held = false;

// What to show is read once the delay is over: it may have changed meanwhile. Shown already, it stays as it is.
function show(anchor: HTMLElement, read: () => Omit<Target, 'listeners'> | undefined): void {
  if (shownTooltip.value?.anchor === anchor) return;
  if (pending) clearTimeout(pending.timer);
  const timer = setTimeout(() => {
    pending = null;
    const target = read();
    if (target?.content && anchor.isConnected) {
      held = false;
      shownTooltip.value = { anchor, content: target.content, side: target.side, interactive: target.interactive };
    }
  }, DELAY_MS);
  pending = { anchor, timer };
}

// An interactive bubble goes once neither it nor its anchor has the pointer, after the grace; any other at once.
function leave(anchor: HTMLElement): void {
  if (shownTooltip.value?.anchor !== anchor || !shownTooltip.value.interactive) return hide(anchor);
  if (grace) clearTimeout(grace);
  grace = setTimeout(() => {
    grace = null;
    if (!held && !anchor.matches(':hover')) hide(anchor);
  }, GRACE_MS);
}

// Hides the tooltip of this anchor only: the pointer may have moved on to the next one already.
function hide(anchor: HTMLElement): void {
  if (pending?.anchor === anchor) {
    clearTimeout(pending.timer);
    pending = null;
  }
  if (shownTooltip.value?.anchor !== anchor) return;
  shownTooltip.value = null;
  held = false;
}

function sideOf(arg: string | undefined): TooltipSide {
  return arg === 'bottom' || arg === 'left' || arg === 'right' ? arg : 'top';
}
