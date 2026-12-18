import { applyPalette, GIFEncoder, quantize, type Color, type Encoder, type FrameOptions } from 'gifenc';

// Frames of the same size, decoded when asked: decoded all at once, a clip of a whole page would not fit in
// memory.
export interface Film {
  width: number;
  height: number;
  count: number;
  frame(index: number): Uint8Array; // RGBA, in a buffer of its own (gifenc reads the whole buffer)
}

const MAX_COLORS = 255; // the 256th entry is the transparent one
const PALETTE_SAMPLES = 4_000_000; // pixels the palette is computed from, at most

// A GIF that loops, played at fps. One palette for all frames, so colors never flicker from one to the next.
// After the first frame, each frame only covers the box around what changed, the pixels in it that did not change
// transparent: a viewer decodes little more than what moves (WebKit decodes each frame again and again), and they
// compress to almost nothing. What the film leaves see-through (alpha 0) in its first frame stays so in all.
export function encodeGif(film: Film, fps: number): Uint8Array {
  const steps = encodeGifSteps(film, (index) => frameDelayMs(index, fps));
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

// The same a frame at a time, each frame shown for its own delay: work beside other work runs a step, then lets
// the rest run.
export function* encodeGifSteps(film: Film, delayMs: (index: number) => number): Generator<void, Uint8Array> {
  const palette = yield* paletteOf(film);
  const transparentIndex = palette.length;
  const gif = GIFEncoder();
  let previous: Uint8Array | undefined;
  for (let index = 0; index < film.count; index++) {
    const rgba = film.frame(index);
    const pixels = applyPalette(rgba, palette);
    const timing = { delay: delayMs(index), dispose: 1 };
    if (previous) {
      const box = clearUnchanged(pixels, rgba, previous, transparentIndex, film.width);
      writeBox(gif, cropped(pixels, film.width, box), box, { ...timing, transparent: true, transparentIndex });
    } else {
      const colors: Color[] = [...palette, [0, 0, 0]];
      const first = { ...timing, palette: colors, repeat: 0 };
      const seeThrough = clearInvisible(pixels, rgba, transparentIndex);
      gif.writeFrame(
        pixels,
        film.width,
        film.height,
        seeThrough ? { ...first, transparent: true, transparentIndex } : first,
      );
    }
    previous = rgba;
    yield;
  }
  gif.finish();
  return gif.bytes();
}

// From the colors of the first frame and of what changes after it, sampled evenly when there are too many.
function* paletteOf(film: Film): Generator<void, Color[]> {
  const perFrame = Math.ceil(PALETTE_SAMPLES / film.count);
  const samples: Uint32Array[] = [];
  let previous: Uint32Array | undefined;
  for (let index = 0; index < film.count; index++) {
    const pixels = new Uint32Array(film.frame(index).buffer);
    samples.push(sample(previous ? changed(pixels, previous) : pixels, perFrame));
    previous = pixels;
    yield;
  }
  const all = new Uint32Array(samples.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of samples) {
    all.set(part, offset);
    offset += part.length;
  }
  return quantize(new Uint8Array(all.buffer), MAX_COLORS);
}

function changed(pixels: Uint32Array, previous: Uint32Array): Uint32Array {
  const out = new Uint32Array(pixels.length);
  let count = 0;
  for (let i = 0; i < pixels.length; i++) if (pixels[i] !== previous[i]) out[count++] = pixels[i] ?? 0;
  return out.subarray(0, count);
}

function sample(pixels: Uint32Array, max: number): Uint32Array {
  if (pixels.length <= max) return pixels;
  const out = new Uint32Array(max);
  const step = pixels.length / max;
  for (let i = 0; i < max; i++) out[i] = pixels[Math.floor(i * step)] ?? 0;
  return out;
}

// A box of pixels within a frame.
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Clears the pixels that did not change, and returns the box around those that did: a pixel when none did.
function clearUnchanged(
  pixels: Uint8Array,
  rgba: Uint8Array,
  previous: Uint8Array,
  transparentIndex: number,
  width: number,
): Box {
  const now = new Uint32Array(rgba.buffer);
  const before = new Uint32Array(previous.buffer);
  let [left, top, right, bottom] = [width, pixels.length, -1, -1];
  for (let i = 0; i < pixels.length; i++) {
    if (now[i] === before[i]) {
      pixels[i] = transparentIndex;
      continue;
    }
    const x = i % width;
    const y = (i - x) / width;
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  }
  if (right < 0) return { x: 0, y: 0, width: 1, height: 1 };
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

function cropped(pixels: Uint8Array, width: number, box: Box): Uint8Array {
  const out = new Uint8Array(box.width * box.height);
  for (let row = 0; row < box.height; row++) {
    const start = (box.y + row) * width + box.x;
    out.set(pixels.subarray(start, start + box.width), row * box.width);
  }
  return out;
}

// gifenc puts each frame at the top left corner: the corner of the box goes into the image descriptor it wrote,
// after the 8 bytes of the graphic control extension before it (GIF89a).
function writeBox(gif: Encoder, pixels: Uint8Array, box: Box, options: FrameOptions): void {
  const start = gif.bytesView().length;
  gif.writeFrame(pixels, box.width, box.height, options);
  const bytes = gif.bytesView();
  const descriptor = start + 8;
  if (bytes[start] !== 0x21 || bytes[descriptor] !== 0x2c)
    throw new Error('gifenc wrote a frame Stripbay cannot place');
  bytes.set([box.x & 0xff, box.x >> 8, box.y & 0xff, box.y >> 8], descriptor + 1);
}

// Tells whether the frame has pixels with no opacity at all, and gives them the transparent entry.
function clearInvisible(pixels: Uint8Array, rgba: Uint8Array, transparentIndex: number): boolean {
  let found = false;
  for (let i = 0; i < pixels.length; i++) {
    if (rgba[i * 4 + 3] !== 0) continue;
    pixels[i] = transparentIndex;
    found = true;
  }
  return found;
}

// GIF delays are in hundredths of a second: cut on the running total, so 30 fps plays 3, 3, 4 and keeps time. Never
// late, each frame is due by the refresh of a 60 Hz screen it belongs to: rounded, one in three would miss it.
function frameDelayMs(index: number, fps: number): number {
  const at = (frame: number) => Math.floor((frame * 100) / fps);
  return (at(index + 1) - at(index)) * 10;
}
