import { applyPalette, GIFEncoder, quantize, type Color, type Encoder, type FrameOptions } from 'gifenc';

// Frames of the same size, decoded when asked: decoded all at once, a clip of a whole page would not fit in
// memory.
export interface Film {
  width: number;
  height: number;
  count: number;
  frame(index: number): Uint8Array; // RGBA, in a buffer of its own (gifenc reads the whole buffer)
}

// `fold`: a frame where nothing changed lengthens the one before it rather than following it. A film of a page that
// rests most of the time keeps few frames, and plays the same.
export interface GifOptions {
  fold: boolean;
}

const MAX_COLORS = 255; // the 256th entry is the transparent one
const PALETTE_SAMPLES = 4_000_000; // pixels the palette is computed from, at most

// A GIF that loops, played at fps. One palette for all frames, so colors never flicker from one to the next.
// After the first frame, the pixels that did not change are transparent: they show the frame before, and
// compress to almost nothing. What the film leaves see-through (alpha 0) in its first frame stays so in all.
export function encodeGif(film: Film, fps: number, options: GifOptions = { fold: false }): Uint8Array {
  const palette = paletteOf(film);
  const transparentIndex = palette.length;
  const gif = options.fold ? folding(GIFEncoder(), transparentIndex) : GIFEncoder();
  let previous: Uint8Array | undefined;
  for (let index = 0; index < film.count; index++) {
    const rgba = film.frame(index);
    const pixels = applyPalette(rgba, palette);
    const timing = { delay: frameDelayMs(index, fps), dispose: 1 };
    if (previous) {
      clearUnchanged(pixels, rgba, previous, transparentIndex);
      gif.writeFrame(pixels, film.width, film.height, { ...timing, transparent: true, transparentIndex });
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
  }
  gif.finish();
  return gif.bytes();
}

// From the colors of the first frame and of what changes after it, sampled evenly when there are too many.
function paletteOf(film: Film): Color[] {
  const perFrame = Math.ceil(PALETTE_SAMPLES / film.count);
  const samples: Uint32Array[] = [];
  let previous: Uint32Array | undefined;
  for (let index = 0; index < film.count; index++) {
    const pixels = new Uint32Array(film.frame(index).buffer);
    samples.push(sample(previous ? changed(pixels, previous) : pixels, perFrame));
    previous = pixels;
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

function clearUnchanged(pixels: Uint8Array, rgba: Uint8Array, previous: Uint8Array, transparentIndex: number): void {
  const now = new Uint32Array(rgba.buffer);
  const before = new Uint32Array(previous.buffer);
  for (let i = 0; i < pixels.length; i++) if (now[i] === before[i]) pixels[i] = transparentIndex;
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

// GIF delays are in hundredths of a second: rounded on the running total, so 30 fps plays 3, 4, 3 and keeps time.
function frameDelayMs(index: number, fps: number): number {
  const at = (frame: number) => Math.round((frame * 100) / fps);
  return (at(index + 1) - at(index)) * 10;
}

// An encoder that writes each frame once the next one is known: a frame that leaves every pixel as it was (all of
// them transparent) adds its time to the one before it.
function folding(gif: Encoder, transparentIndex: number): Encoder {
  let held: { index: Uint8Array; width: number; height: number; options: FrameOptions } | undefined;
  const release = () => held && gif.writeFrame(held.index, held.width, held.height, held.options);
  return {
    writeFrame(index, width, height, options = {}) {
      if (held && options.transparent && index.every((pixel) => pixel === transparentIndex)) {
        held.options = { ...held.options, delay: (held.options.delay ?? 0) + (options.delay ?? 0) };
        return;
      }
      release();
      held = { index, width, height, options };
    },
    finish() {
      release();
      gif.finish();
    },
    bytes: () => gif.bytes(),
  };
}
