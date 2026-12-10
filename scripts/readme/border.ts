import type { Rgba } from '../../src/shot/png';

// The edge of a capture, so that it stands out on the page that shows it, light or dark: rounded corners with
// nothing outside them, and a thin line all around.

const RADIUS = 10; // CSS pixels
const LINE = 1;
const INK = [128, 137, 148]; // a grey that reads on a light capture as on a dark one
const INK_SHARE = 0.45; // how much of the line is ink, the rest being the capture under it

// Draws it on the image, in place. A GIF has no partial transparency: crisp leaves each pixel whole, in or out.
export function drawBorder(image: Rgba, scale: number, crisp = false): void {
  const shape = { width: image.width, height: image.height, radius: RADIUS * scale };
  const line = LINE * scale;
  const reach = Math.ceil(Math.max(shape.radius, line)) + 1; // deeper than that, a pixel is left as it is
  for (let y = 0; y < image.height; y++) {
    const nearTopOrBottom = y < reach || y >= image.height - reach;
    for (let x = 0; x < image.width; x++) {
      if (!nearTopOrBottom && x === reach) x = image.width - reach; // the middle of the row is untouched
      const depth = depthOf(x + 0.5, y + 0.5, shape);
      const inside = crisp ? Number(depth >= 0) : clamp(depth + 0.5);
      const onLine = crisp ? Number(depth >= 0 && depth < line) : inside * clamp(line - depth + 0.5);
      paint(image.data, (y * image.width + x) * 4, inside, onLine * INK_SHARE);
    }
  }
}

interface Shape {
  width: number;
  height: number;
  radius: number;
}

// How far inside the rounded rectangle a point is, in pixels: negative outside. Past the radius, any depth does.
function depthOf(x: number, y: number, { width, height, radius }: Shape): number {
  const toCornerX = Math.max(radius - x, x - (width - radius), 0);
  const toCornerY = Math.max(radius - y, y - (height - radius), 0);
  return radius - Math.hypot(toCornerX, toCornerY);
}

function paint(data: Uint8Array, at: number, opacity: number, ink: number): void {
  for (let channel = 0; channel < 3; channel++) {
    const color = (data[at + channel] ?? 0) * (1 - ink) + (INK[channel] ?? 0) * ink;
    data[at + channel] = opacity === 0 ? 0 : Math.round(color);
  }
  data[at + 3] = Math.round(opacity * 255);
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}
