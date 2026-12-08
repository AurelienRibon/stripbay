import { onBeforeUnmount, onMounted } from 'vue';

export interface ShortcutActions {
  newTicket: () => void;
  dictateTicket: () => void;
  focusSearch: () => void;
  askAgent: () => void;
  closeChat: () => boolean; // whether it was open
  goOverview: () => void;
  back: () => void;
}

const CHORD_MS = 1000;
const BACK_KEYS = ['Escape', 'Backspace', 'Delete'];

// Single-key shortcuts: c, d, a, /, j, k, Esc, Delete and the "g o" chord. They never fire while typing, and
// Esc is left to an open dialog or menu, which closes itself. Delete (the Mac's ⌫, or ⌦) goes back like Esc.
// Esc in a text field leaves it, unless a dictation or a completion running in it took the key first. Anywhere
// else, Esc closes the chat when it is open, and only then goes back.
export function useShortcuts(actions: ShortcutActions): void {
  let chordAt = 0;

  function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (BACK_KEYS.includes(event.key)) {
      const target = event.target;
      const escape = event.key === 'Escape';
      if (overlayOpen()) return;
      if (isTyping(target)) {
        if (escape) run(event, () => target.blur());
      } else if (!escape || !actions.closeChat()) actions.back();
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

  onMounted(() => document.addEventListener('keydown', onKeydown));
  onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));
}

function run(event: KeyboardEvent, action: () => void): void {
  event.preventDefault();
  action();
}

// j/k walk the [data-nav] elements of the page (ticket links), in document order.
function moveFocus(step: number): void {
  const items = [...document.querySelectorAll<HTMLElement>('main [data-nav]')];
  if (!items.length) return;
  const current = items.findIndex((item) => item === document.activeElement);
  const next = current === -1 ? (step > 0 ? 0 : items.length - 1) : current + step;
  const target = items[Math.min(Math.max(next, 0), items.length - 1)];
  target?.focus();
  target?.scrollIntoView({ block: 'nearest' });
}

export function isTyping(target: EventTarget | null): target is HTMLElement {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

// A dialog, a menu or a card is open: it closes on Esc by itself. A tooltip is a popover too, and takes no key.
export function overlayOpen(): boolean {
  return document.querySelector("dialog[open], :popover-open:not([role='tooltip'])") !== null;
}
