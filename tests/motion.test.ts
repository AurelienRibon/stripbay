import { describe, expect, test } from 'bun:test';
import { findPops, sampleOf, type Sample } from '../src/shot/motion';

const WIDTH = 160;
const HEIGHT = 80; // cells of 20x10 pixels

describe('findPops', () => {
  test('finds a block that shows up in one frame, where it is', () => {
    const frames = film(12, (index) => (index >= 6 ? [block(40, 20, 40, 20)] : []));
    expect(findPops(frames)).toEqual([
      { first: 6, last: 6, box: { left: 0.25, top: 0.25, right: 0.5, bottom: 0.5 }, share: 4 / 64 },
    ]);
  });

  test('finds a block shown for two frames as one pop', () => {
    const frames = film(12, (index) => (index === 6 || index === 7 ? [block(0, 0, 40, 20)] : []));
    expect(findPops(frames)?.map(({ first, last }) => [first, last])).toEqual([[6, 8]]);
  });

  test('tells apart blocks that pop in the same frame but do not touch', () => {
    const frames = film(12, (index) => (index >= 6 ? [block(0, 0, 40, 20), block(120, 60, 40, 20)] : []));
    expect(findPops(frames)?.map(({ box }) => [box.left, box.top])).toEqual([
      [0, 0],
      [0.75, 0.75],
    ]);
  });

  test('finds nothing in a block that glides, nor in one that fades in', () => {
    const glide = film(20, (index) => [block(index * 4, 20, 40, 20)]);
    const fade = film(20, (index) => (index >= 6 ? [block(40, 20, 40, 20, 255 - Math.min(10, index - 5) * 25)] : []));
    expect([findPops(glide), findPops(fade)]).toEqual([[], []]);
  });

  test('cannot tell on a clip of a few frames', () => {
    expect(findPops(film(7, () => []))).toBeNull();
  });
});

describe('sampleOf', () => {
  test('reduces a frame to 160 pixels wide, each the mean luma of its block', () => {
    const width = 320;
    const height = 40;
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) data.set(i % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255], i * 4);
    const sample = sampleOf({ width, height, data });
    expect([sample.width, sample.height]).toEqual([160, 20]);
    expect(new Set(sample.gray)).toEqual(new Set([128]));
  });
});

interface Block {
  x: number;
  y: number;
  width: number;
  height: number;
  gray: number;
}

function block(x: number, y: number, width: number, height: number, gray = 0): Block {
  return { x, y, width, height, gray };
}

// White frames, with the blocks of each frame drawn on them.
function film(count: number, blocks: (index: number) => Block[]): Sample[] {
  return Array.from({ length: count }, (_, index) => {
    const gray = new Uint8Array(WIDTH * HEIGHT).fill(255);
    for (const { x, y, width, height, gray: shade } of blocks(index)) {
      for (let row = y; row < Math.min(HEIGHT, y + height); row++) {
        gray.fill(shade, row * WIDTH + x, row * WIDTH + Math.min(WIDTH, x + width));
      }
    }
    return { width: WIDTH, height: HEIGHT, gray };
  });
}
