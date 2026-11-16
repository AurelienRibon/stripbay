import type { Box, Size } from './popover-spot';

// Where a tooltip sits next to its target: on the side asked for, centred on the target, or on the opposite
// side when only that one has room. It stays inside the viewport along the target's edge.

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

export interface TooltipSpot {
  side: TooltipSide;
  top: number;
  left: number;
}

const GAP = 6; // between the target and the tooltip
const MARGIN = 8; // from the edges of the viewport

const OPPOSITE: Record<TooltipSide, TooltipSide> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

export function tooltipSpot(target: Box, tip: Size, viewport: Size, wanted: TooltipSide): TooltipSpot {
  const side =
    fits(wanted, target, tip, viewport) || !fits(OPPOSITE[wanted], target, tip, viewport) ? wanted : OPPOSITE[wanted];
  const middleX = (target.left + target.right) / 2;
  const middleY = (target.top + target.bottom) / 2;
  const centredLeft = clamp(middleX - tip.width / 2, MARGIN, viewport.width - tip.width - MARGIN);
  const centredTop = clamp(middleY - tip.height / 2, MARGIN, viewport.height - tip.height - MARGIN);
  switch (side) {
    case 'top':
      return { side, top: target.top - GAP - tip.height, left: centredLeft };
    case 'bottom':
      return { side, top: target.bottom + GAP, left: centredLeft };
    case 'left':
      return { side, top: centredTop, left: target.left - GAP - tip.width };
    case 'right':
      return { side, top: centredTop, left: target.right + GAP };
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
