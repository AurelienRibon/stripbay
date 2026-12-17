import { onBeforeUnmount, onMounted } from 'vue';

export interface ShortcutActions {
  newTicket: () => void;
  dictateTicket: () => void;
  focusSearch: () => void;
  askAgent: () => void;
  closeChat: () => boolean; // whether it was open
  goOverview: () => void;
  back: () => boolean; // whether there was a ticket to leave
}

const CHORD_MS = 1000;
const BACK_KEYS = ['Escape', 'Backspace', 'Delete'];

// Single-key shortcuts: c, d, a, /, j, k, Esc, Delete and the "g o" chord. They never fire while typing.
// Esc closes the open dialog or menu, the innermost one. Delete (the Mac's ⌫, or ⌦) goes back like Esc. Esc in a
// text field leaves it, unless a dictation or a completion running in it took the key first. Anywhere else, Esc
// closes the chat when it is open, and only then goes back.
// These keys are taken only when they do something: WKWebView hands a key the page left to macOS, whose beep says
// there was nothing to do.
export function useShortcuts(actions: ShortcutActions): void {
  let chordAt = 0;

  function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (BACK_KEYS.includes(event.key)) {
      if (handleBackKey(event)) event.preventDefault();
      return;
    }
    if (isTyping(event.target) || overlayOpen()) return;
    const chord = Date.now() - chordAt < CHORD_MS;
    chordAt = 0;
    if (chord && event.key === 'o') return run(event, actions.goOverview);
    if (event.key === 'g') chordAt = Date.now();
    else if (event.key === 'c') run(event, actions.newTicket);
    else if (event.key === 'd') run(event, actions.dictateTicket);
    else if (event.key === '/') run(event, actions.focusSearch);
    else if (event.key === 'a') run(event, actions.askAgent);
    else if (event.key === 'j') run(event, () => moveFocus(1));
    else if (event.key === 'k') run(event, () => moveFocus(-1));
  }

  // Esc, Delete or Backspace. Says whether it did something.
  function handleBackKey(event: KeyboardEvent): boolean {
    const target = event.target;
    const escape = event.key === 'Escape';
    if (overlayOpen()) return escape && closeTopOverlay();
    if (isTyping(target)) {
      if (escape) target.blur();
      return escape;
    }
    return (escape && actions.closeChat()) || actions.back();
  }

  onMounted(() => document.addEventListener('keydown', onKeydown));
  onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));
}

function run(event: KeyboardEvent, action: () => void): void {
  event.preventDefault();
  action();
}

// j/k walk the [data-nav] elements of the page (ticket links, strips), in document order. With the focus on none
// of them, from the one the page marks as current.
function moveFocus(step: number): void {
  const items = [...document.querySelectorAll<HTMLElement>('main [data-nav]')];
  if (!items.length) return;
  const focused = items.findIndex((item) => item === document.activeElement);
  const current = focused === -1 ? items.findIndex((item) => item.getAttribute('aria-current') === 'true') : focused;
  const next = current === -1 ? (step > 0 ? 0 : items.length - 1) : current + step;
  const target = items[Math.min(Math.max(next, 0), items.length - 1)];
  target?.focus();
  target?.scrollIntoView({ block: 'nearest' });
}

export function isTyping(target: EventTarget | null): target is HTMLElement {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

// A dialog, a menu or a card is open: Esc is theirs. A tooltip is a popover too, and takes no key, and neither does a
// dialog on its way out (ModalDialog.vue).
export function overlayOpen(): boolean {
  return document.querySelector("dialog[open]:not([data-leaving]), :popover-open:not([role='tooltip'])") !== null;
}

// The browser would close it on Esc too, but only on a key the page left, which macOS beeps at. Says whether there
// was one.
function closeTopOverlay(): boolean {
  const overlay = topOverlay();
  if (overlay instanceof HTMLDialogElement) overlay.requestClose();
  else overlay?.hidePopover();
  return overlay !== undefined;
}

// The modal dialog or light-dismiss popover (a menu, a card) on top: the innermost (a menu opened in a dialog). Of
// two apart, the popover, as opening a dialog closes those outside it, else the last (a viewer sent to the end of
// the page, over a dialog). Manual popovers (search results, completions) close on their own keys.
function topOverlay(): HTMLElement | undefined {
  const open = [
    ...document.querySelectorAll<HTMLElement>(
      "dialog:modal:not([data-leaving]), :popover-open:not([popover='manual'])",
    ),
  ];
  const innermost = open.filter((overlay) => !open.some((other) => other !== overlay && overlay.contains(other)));
  return innermost.find((overlay) => overlay.popover !== null) ?? innermost.at(-1);
}
