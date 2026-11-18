import type { Box } from './popover-spot';

// What a text field (a textarea, a one-line input) does not say by itself: where one of its characters is drawn,
// and how to write in it the way typing does.

export type TextField = HTMLTextAreaElement | HTMLInputElement;

const TEXT_INPUTS = new Set(['text', 'search']);

// The field an event comes from, when it holds free text: not a password, a number or a date.
export function textFieldOf(target: EventTarget | null): TextField | null {
  if (target instanceof HTMLTextAreaElement) return target;
  return target instanceof HTMLInputElement && TEXT_INPUTS.has(target.type) ? target : null;
}

// The caret, null while a selection spans several characters.
export function caretOf(field: TextField): number | null {
  return field.selectionStart === field.selectionEnd ? field.selectionEnd : null;
}

// Replaces a span of the text as typing would: the field's owner hears an input, and undo takes it back.
export function writeText(field: TextField, start: number, end: number, text: string): void {
  field.setSelectionRange(start, end);
  if (document.execCommand('insertText', false, text)) return;
  field.setRangeText(text, start, end, 'end');
  field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
}

// Where the character at `index` is drawn, in the viewport: the left edge of its line box. A hidden copy of the
// field, laid out like it, holds the text in two parts and tells where the second one starts. That part carries
// the rest of the text: a word wraps to the next line as a whole, in the copy as in the field.
export function characterBox(field: TextField, index: number): Box {
  const copy = copyOf(field);
  const rest = document.createElement('span');
  copy.textContent = field.value.slice(0, index);
  rest.textContent = field.value.slice(index) || '.';
  copy.append(rest);
  document.body.append(copy);
  const origin = copy.getBoundingClientRect();
  const first = rest.getClientRects()[0] ?? origin;
  copy.remove();

  const frame = field.getBoundingClientRect();
  const left = frame.left + field.clientLeft + (first.left - origin.left) - field.scrollLeft;
  const top = frame.top + field.clientTop + (first.top - origin.top) - field.scrollTop;
  return { left, right: left, top, bottom: top + first.height };
}

// What decides where a text wraps and how tall its lines are.
const TEXT_STYLES = [
  'direction',
  'fontFamily',
  'fontSize',
  'fontStretch',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'letterSpacing',
  'lineHeight',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'tabSize',
  'textAlign',
  'textIndent',
  'textTransform',
  'wordSpacing',
] as const;

// As wide as the inside of the field, scrollbar left out, with its padding and no border: its corner is the
// corner of what the field scrolls.
function copyOf(field: TextField): HTMLDivElement {
  const copy = document.createElement('div');
  const style = getComputedStyle(field);
  for (const name of TEXT_STYLES) copy.style[name] = style[name];
  Object.assign(copy.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    visibility: 'hidden',
    boxSizing: 'border-box',
    width: `${field.clientWidth}px`,
    whiteSpace: field instanceof HTMLTextAreaElement ? 'pre-wrap' : 'pre',
    overflowWrap: 'break-word',
  });
  return copy;
}
