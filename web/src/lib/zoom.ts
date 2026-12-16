// The zoom of an image in the media viewer: scaled around its center, then moved by `x` and `y`. Everything is in
// pixels of the stage that holds it, where the image fits in `box` unzoomed.

export interface View {
  scale: number;
  x: number;
  y: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Frame {
  width: number;
  height: number;
  box: { left: number; top: number; width: number; height: number };
}

export interface ZoomLimits {
  closeUp: number; // what a double click zooms to: the pixels of the image on those of the screen, 2 at least
  max: number; // a pixel of the image on 2 of the page, 4 at least
}

export const FIT: View = { scale: 1, x: 0, y: 0 };

// Scaled to `scale`, the point of the image under `focus` stays under it.
export function zoomAround(view: View, scale: number, focus: Point, frame: Frame): View {
  const center = centerOf(frame);
  const ratio = scale / view.scale;
  return {
    scale,
    x: focus.x - center.x - ratio * (focus.x - center.x - view.x),
    y: focus.y - center.y - ratio * (focus.y - center.y - view.y),
  };
}

// Within the stage: wider than it, the image covers it from edge to edge; narrower, it stays at its center. Same for
// the height.
export function confine(view: View, frame: Frame): View {
  const center = centerOf(frame);
  return {
    scale: view.scale,
    x: confineAxis(view.x, view.scale * frame.box.width, center.x, frame.width),
    y: confineAxis(view.y, view.scale * frame.box.height, center.y, frame.height),
  };
}

export function zoomLimits(naturalWidth: number, fitWidth: number, pixelRatio: number): ZoomLimits {
  const max = Math.max(4, (2 * naturalWidth) / fitWidth);
  return { closeUp: Math.min(max, Math.max(2, naturalWidth / (fitWidth * pixelRatio))), max };
}

function centerOf({ box }: Frame): Point {
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function confineAxis(shift: number, size: number, center: number, stage: number): number {
  const centered = stage / 2 - center;
  if (size <= stage) return centered;
  const reach = (size - stage) / 2;
  return Math.min(centered + reach, Math.max(centered - reach, shift));
}
