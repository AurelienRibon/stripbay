// Where a card opens next to the button that showed it, like a tooltip: above the button, or below it when
// there is more room there. Above, the bottom of the card (where the launcher keeps its presets and its launch
// button) is next to the pointer. Its right edge lines up with the button's, inside the viewport, and its
// caret points at the middle of the button.

export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface Size {
  width: number;
  height: number;
}

export type Side = 'above' | 'below';

export interface PopoverSpot {
  side: Side;
  // From the bottom of the viewport above the button, from its top below it: the card grows away from it.
  offset: number;
  left: number;
  caret: number; // from the left edge of the card
}

const GAP = 8; // between the button and the card, the caret in it
const MARGIN = 8; // from the edges of the viewport
const CARET_INSET = 16; // keeps the caret off the rounded corners

export function popoverSpot(button: Box, card: Size, viewport: Size): PopoverSpot {
  const roomAbove = button.top - GAP - MARGIN;
  const roomBelow = viewport.height - button.bottom - GAP - MARGIN;
  const side: Side = roomAbove >= card.height || roomAbove > roomBelow ? 'above' : 'below';
  const left = clamp(button.right - card.width, MARGIN, viewport.width - card.width - MARGIN);
  const middle = (button.left + button.right) / 2;
  return {
    side,
    offset: side === 'above' ? viewport.height - button.top + GAP : button.bottom + GAP,
    left,
    caret: clamp(middle - left, CARET_INSET, card.width - CARET_INSET),
  };
}

// The low bound wins when the range is empty: a card wider than the viewport starts at its left edge.
function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, high));
}
