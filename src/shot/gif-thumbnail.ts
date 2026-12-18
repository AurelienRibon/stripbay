import { GifReader } from 'omggif';
import { encodeGifSteps, type Film } from './gif';

// The steps that make the copy of an animated GIF a thumbnail plays: the same frames at the same pace, `height`
// pixels high. Null for a GIF that needs none: a still one, or one a copy would not make half as many pixels (its
// frames encoded again would cost about as much to decode). Each frame is decoded twice, once for the palette and
// once to encode it, rather than all of them kept in memory. Throws on a broken GIF.
export function gifThumbnail(bytes: Uint8Array, height: number): Generator<void, Uint8Array> | null {
  const gif = new GifReader(bytes);
  if (gif.numFrames() < 2 || gif.height < height * Math.SQRT2) return null;
  return encodeGifSteps(shrunkFilm(gif, height), (index) => gif.frameInfo(index).delay * 10);
}

function shrunkFilm(gif: GifReader, height: number): Film {
  const width = Math.max(1, Math.round((gif.width * height) / gif.height));
  const shrink = boxShrink(gif.width, gif.height, width, height);
  const player = gifPlayer(gif);
  return { width, height, count: gif.numFrames(), frame: (index) => shrink(player(index)) };
}

// The whole picture once a frame is drawn, frames played in order: each one draws over what the one before left,
// once that one is disposed of as it asks (cleared, or the picture before it put back). Going back plays again
// from the first.
function gifPlayer(gif: GifReader): (index: number) => Uint8Array {
  const canvas = new Uint8Array(gif.width * gif.height * 4);
  let next = 0;
  let before: Uint8Array | null = null; // the picture before the last frame drawn, when it asks to be put back

  function draw(index: number): void {
    if (index > 0) dispose(gif.frameInfo(index - 1));
    before = gif.frameInfo(index).disposal === 3 ? canvas.slice() : null;
    gif.decodeAndBlitFrameRGBA(index, canvas);
  }

  function dispose(frame: ReturnType<GifReader['frameInfo']>): void {
    if (frame.disposal === 3 && before) canvas.set(before);
    if (frame.disposal !== 2) return;
    for (let y = frame.y; y < frame.y + frame.height; y++) {
      const start = (y * gif.width + frame.x) * 4;
      canvas.fill(0, start, start + frame.width * 4);
    }
  }

  return (index) => {
    if (index < next) {
      canvas.fill(0);
      next = 0;
    }
    while (next <= index) draw(next++);
    return canvas;
  };
}

// Each pixel of the smaller picture averages the ones it covers, in a buffer of its own. A GIF pixel is opaque or
// see-through: the smaller one is see-through where most of what it covers is.
function boxShrink(fromWidth: number, fromHeight: number, width: number, height: number) {
  const columns = spans(fromWidth, width);
  const rows = spans(fromHeight, height);
  return (rgba: Uint8Array): Uint8Array => {
    const out = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      const [top, bottom] = rows[y] ?? [0, 0];
      for (let x = 0; x < width; x++) {
        const [left, right] = columns[x] ?? [0, 0];
        let red = 0;
        let green = 0;
        let blue = 0;
        let opaque = 0;
        for (let row = top; row < bottom; row++) {
          for (let i = (row * fromWidth + left) * 4, end = (row * fromWidth + right) * 4; i < end; i += 4) {
            if (rgba[i + 3] === 0) continue;
            red += rgba[i] ?? 0;
            green += rgba[i + 1] ?? 0;
            blue += rgba[i + 2] ?? 0;
            opaque++;
          }
        }
        if (opaque * 2 < (bottom - top) * (right - left)) continue;
        const at = (y * width + x) * 4;
        out[at] = Math.round(red / opaque);
        out[at + 1] = Math.round(green / opaque);
        out[at + 2] = Math.round(blue / opaque);
        out[at + 3] = 255;
      }
    }
    return out;
  };
}

// The source pixels [start, end) each of `to` pixels covers, at least one each.
function spans(from: number, to: number): [number, number][] {
  return Array.from({ length: to }, (_, i) => {
    const start = Math.floor((i * from) / to);
    return [start, Math.max(Math.floor(((i + 1) * from) / to), start + 1)];
  });
}
