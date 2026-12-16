import { describe, expect, test } from 'bun:test';
import { confine, FIT, zoomAround, zoomLimits, type Frame, type View } from '../web/src/lib/zoom';

// A stage of 1000 x 800 with an image of 400 x 600 at its center.
const frame: Frame = { width: 1000, height: 800, box: { left: 300, top: 100, width: 400, height: 600 } };

// Where a point of the unzoomed image lands on the stage.
function onStage(view: View, point: { x: number; y: number }): { x: number; y: number } {
  return { x: 500 + view.x + view.scale * (point.x - 500), y: 400 + view.y + view.scale * (point.y - 400) };
}

describe('zoomAround', () => {
  test('keeps the point under the pointer where it is', () => {
    const focus = { x: 350, y: 200 };
    const view = zoomAround(FIT, 3, focus, frame);
    expect(onStage(view, focus)).toEqual(focus);
  });

  test('keeps it there over several steps, from a moved view', () => {
    const focus = { x: 640, y: 520 };
    const zoomed = zoomAround(zoomAround(FIT, 2, { x: 400, y: 300 }, frame), 2.5, focus, frame);
    const under = {
      x: 500 + (focus.x - 500 - zoomed.x) / zoomed.scale,
      y: 400 + (focus.y - 400 - zoomed.y) / zoomed.scale,
    };
    const view = zoomAround(zoomed, 4, focus, frame);
    expect(onStage(view, under).x).toBeCloseTo(focus.x);
    expect(onStage(view, under).y).toBeCloseTo(focus.y);
  });
});

describe('confine', () => {
  test('keeps an image smaller than the stage at its center', () => {
    expect(confine({ scale: 1.2, x: 80, y: -40 }, frame)).toEqual({ scale: 1.2, x: 0, y: 0 });
  });

  test('keeps the edges of a larger image out of the stage', () => {
    // 1600 x 2400: 300 px to spare on each side, 800 above and below.
    expect(confine({ scale: 4, x: 500, y: -900 }, frame)).toEqual({ scale: 4, x: 300, y: -800 });
    expect(confine({ scale: 4, x: -120, y: 640 }, frame)).toEqual({ scale: 4, x: -120, y: 640 });
  });

  test('centers each axis on its own', () => {
    // 800 x 1200: narrower than the stage, taller.
    expect(confine({ scale: 2, x: 150, y: 900 }, frame)).toEqual({ scale: 2, x: 0, y: 200 });
  });
});

describe('zoomLimits', () => {
  test('a double click shows the pixels of the image as they were taken', () => {
    // A retina capture of a full page, shown 410 px wide.
    expect(zoomLimits(2880, 410, 2).closeUp).toBeCloseTo(3.51);
  });

  test('zooms in twice at least on a double click, never past the max', () => {
    expect(zoomLimits(1200, 1000, 2)).toEqual({ closeUp: 2, max: 4 });
    expect(zoomLimits(20000, 400, 1)).toEqual({ closeUp: 50, max: 100 });
    expect(zoomLimits(0, 400, 2)).toEqual({ closeUp: 2, max: 4 });
  });
});
