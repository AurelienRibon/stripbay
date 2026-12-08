import { shallowRef, type Directive } from 'vue';
import type { Artifact, Pin } from '../../../src/core/types';
import type { StoredFile } from '../lib/api';

// The Finder tip: under the artifact or the pin the pointer rests on, a small bubble with the action every stored
// file has, Show in Finder, while the tooltip above says what it is. One bubble serves the whole UI (FinderTipLayer,
// mounted once). `v-finder-tip="artifactFile(artifact)"` puts it on an element; a link has no file, and no tip.
// It shows with the tooltip, and stays while the pointer crosses over to it.

export interface ShownFinderTip {
  anchor: HTMLElement;
  file: StoredFile;
}

export const shownFinderTip = shallowRef<ShownFinderTip | null>(null);

export const vFinderTip: Directive<HTMLElement, StoredFile | null> = {
  mounted(el, binding) {
    const listeners: Listeners = { mouseenter: () => enter(el), mouseleave: () => leave(el) };
    for (const [event, listener] of Object.entries(listeners)) el.addEventListener(event, listener);
    anchors.set(el, { file: binding.value ?? null, listeners });
  },
  updated(el, binding) {
    const anchor = anchors.get(el);
    if (!anchor) return;
    anchor.file = binding.value ?? null;
    if (!anchor.file && shownFinderTip.value?.anchor === el) hideFinderTip();
  },
  beforeUnmount(el) {
    const anchor = anchors.get(el);
    for (const [event, listener] of Object.entries(anchor?.listeners ?? {})) el.removeEventListener(event, listener);
    anchors.delete(el);
    if (pending?.anchor === el) cancelShow();
    if (shownFinderTip.value?.anchor === el) hideFinderTip();
  },
};

export function artifactFile(artifact: Pick<Artifact, 'id' | 'kind'>): StoredFile | null {
  return artifact.kind === 'link' ? null : { artifact: artifact.id };
}

export function pinFile(pin: Pick<Pin, 'id' | 'kind'>): StoredFile | null {
  return pin.kind === 'link' ? null : { pin: pin.id };
}

// The pointer reached the bubble: it stays.
export function holdFinderTip(): void {
  cancelHide();
}

// The pointer left the bubble: it goes, unless the pointer comes back in time.
export function releaseFinderTip(): void {
  scheduleHide();
}

export function hideFinderTip(): void {
  cancelHide();
  shownFinderTip.value = null;
}

const SHOW_DELAY_MS = 120; // the delay of the tooltip, for both to show together
const HIDE_DELAY_MS = 300; // long enough to cross the gap between the anchor and the bubble

type Listeners = Record<'mouseenter' | 'mouseleave', () => void>;

interface Anchor {
  file: StoredFile | null;
  listeners: Listeners;
}

const anchors = new WeakMap<HTMLElement, Anchor>();
let pending: { anchor: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
let hiding: ReturnType<typeof setTimeout> | null = null;

// Back on the anchor of the bubble, it stays. On another one, its bubble replaces this one after the delay; the
// file is read then, it may have changed meanwhile.
function enter(anchor: HTMLElement): void {
  if (shownFinderTip.value?.anchor === anchor) return cancelHide();
  cancelShow();
  const timer = setTimeout(() => {
    pending = null;
    const file = anchors.get(anchor)?.file;
    if (!file || !anchor.isConnected) return;
    cancelHide();
    shownFinderTip.value = { anchor, file };
  }, SHOW_DELAY_MS);
  pending = { anchor, timer };
}

function leave(anchor: HTMLElement): void {
  if (pending?.anchor === anchor) cancelShow();
  if (shownFinderTip.value?.anchor === anchor) scheduleHide();
}

function cancelShow(): void {
  if (pending) clearTimeout(pending.timer);
  pending = null;
}

function scheduleHide(): void {
  cancelHide();
  hiding = setTimeout(hideFinderTip, HIDE_DELAY_MS);
}

function cancelHide(): void {
  if (hiding) clearTimeout(hiding);
  hiding = null;
}
