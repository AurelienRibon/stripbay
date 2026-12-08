import type { Box } from './popover-spot';

// The way from where the pointer left an element to a box it may be heading for (an interactive tooltip, or back
// to its target): the convex hull of the box and of a small square around the exit point. A pointer going
// straight from one to the other stays on it; one going anywhere else leaves it at its first moves.

export interface Point {
  x: number;
  y: number;
}

const SLACK = 4; // around the exit point: a hand is never perfectly straight

export function pointerWay(from: Point, to: Box): Point[] {
  return convexHull([
    { x: from.x - SLACK, y: from.y - SLACK },
    { x: from.x + SLACK, y: from.y - SLACK },
    { x: from.x + SLACK, y: from.y + SLACK },
    { x: from.x - SLACK, y: from.y + SLACK },
    { x: to.left, y: to.top },
    { x: to.right, y: to.top },
    { x: to.right, y: to.bottom },
    { x: to.left, y: to.bottom },
  ]);
}

// On its edge counts as on it.
export function isOnWay(point: Point, way: Point[]): boolean {
  return way.every((start, i) => cross(start, way[(i + 1) % way.length]!, point) >= 0);
}

// Andrew's monotone chain: each edge of the hull has its inside on the left (a positive cross).
function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (ordered: Point[]): Point[] => {
    const chain: Point[] = [];
    for (const point of ordered) {
      while (chain.length >= 2 && cross(chain[chain.length - 2]!, chain[chain.length - 1]!, point) <= 0) chain.pop();
      chain.push(point);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

// Positive when c is on the left of the line from a to b.
function cross(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
