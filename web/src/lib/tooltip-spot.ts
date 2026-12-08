import type { Box, Size } from './popover-spot';

// Where a tooltip sits next to its target: on the side asked for, centred on the target, or else on the first
// side with room, the opposite one first, then those across. A side another bubble of the same target holds already
// is out. With room nowhere, the side asked for. It stays inside the viewport along the target's edge, its caret
// still on the middle of the target.

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

export interface TooltipSpot {
  side: TooltipSide;
  top: number;
  left: number;
  caret: number; // along the edge facing the target: from the tooltip's left (top, bottom) or top (left, right)
}

const GAP = 8; // between the target and the tooltip, the caret in it
const MARGIN = 8; // from the edges of the viewport
const CARET_INSET = 8; // keeps the caret off the rounded corners

const FALLBACKS: Record<TooltipSide, TooltipSide[]> = {
  top: ['top', 'bottom', 'right', 'left'],
  bottom: ['bottom', 'top', 'right', 'left'],
  left: ['left', 'right', 'top', 'bottom'],
  right: ['right', 'left', 'top', 'bottom'],
};

export function tooltipSpot(
  target: Box,
  tip: Size,
  viewport: Size,
  wanted: TooltipSide,
  taken?: TooltipSide,
): TooltipSpot {
  const free = FALLBACKS[wanted].filter((candidate) => candidate !== taken);
  const side = free.find((candidate) => fits(candidate, target, tip, viewport)) ?? wanted;
  const middleX = (target.left + target.right) / 2;
  const middleY = (target.top + target.bottom) / 2;
  const centredLeft = clamp(middleX - tip.width / 2, MARGIN, viewport.width - tip.width - MARGIN);
  const centredTop = clamp(middleY - tip.height / 2, MARGIN, viewport.height - tip.height - MARGIN);
  const caretX = clamp(middleX - centredLeft, CARET_INSET, tip.width - CARET_INSET);
  const caretY = clamp(middleY - centredTop, CARET_INSET, tip.height - CARET_INSET);
  switch (side) {
    case 'top':
      return { side, top: target.top - GAP - tip.height, left: centredLeft, caret: caretX };
    case 'bottom':
      return { side, top: target.bottom + GAP, left: centredLeft, caret: caretX };
    case 'left':
      return { side, top: centredTop, left: target.left - GAP - tip.width, caret: caretY };
    case 'right':
      return { side, top: centredTop, left: target.right + GAP, caret: caretY };
  }
}

function fits(side: TooltipSide, target: Box, tip: Size, viewport: Size): boolean {
  switch (side) {
    case 'top':
      return target.top - GAP - tip.height >= MARGIN;
    case 'bottom':
      return target.bottom + GAP + tip.height <= viewport.height - MARGIN;
    case 'left':
      return target.left - GAP - tip.width >= MARGIN;
    case 'right':
      return target.right + GAP + tip.width <= viewport.width - MARGIN;
  }
}

// The low bound wins when the range is empty: a tooltip wider than the viewport starts at its left edge.
function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, high));
}
