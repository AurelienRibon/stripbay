import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { StripbayError } from '../core/errors';
import { encodeGif, type Film } from './gif';
import { loadPage, evaluate, withHeadlessPage, type HeadlessPage } from './page';
import { installPlayer, measure, seek, type ElementBox } from './player';
import { decodePng, type Rgba } from './png';

export interface ClipOptions {
  url: string;
  out: string; // absolute path of the GIF to write
  width: number; // of the viewport, in CSS pixels
  height: number;
  scale: number; // device pixels per CSS pixel
  area: Area;
  durationMs: number;
  fps: number;
  schemes: Scheme[]; // side by side, in this order
  before: string | undefined; // script run in the page once it settled, to reach the state to film
  waitMs: number; // after the load event, for the page to fetch its data and settle
}

// What to film: an element and a margin around it, a rectangle of the viewport, or all of it (null).
export type Area = { selector: string } | { rect: Rect } | null;

export type Scheme = 'light' | 'dark';

// In CSS pixels of the viewport, unless said otherwise.
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Size {
  width: number;
  height: number;
}

// The RGBA pixels of a frame, of the area filmed.
type Frame = () => Uint8Array;

export interface Clip {
  path: string;
  width: number;
  height: number;
  frames: number;
  bytes: number;
}

const MARGIN = 24; // CSS pixels around the element of a selector
const SETUP_BUDGET_MS = 20_000; // per scheme, to start the browser and load the page
const FRAME_BUDGET_MS = 1000;

// Films the page frame by frame with its animations played by hand, so the time a capture takes never shows in
// the motion, and encodes the frames into a GIF that loops.
export async function takeClip(options: ClipOptions): Promise<Clip> {
  const times = frameTimes(options.durationMs, options.fps);
  const perScheme = SETUP_BUDGET_MS + options.waitMs + times.length * FRAME_BUDGET_MS;
  const task = { label: 'Clip', budgetMs: options.schemes.length * perScheme };
  const { reels, size } = await withHeadlessPage(options, task, (page) => filmSchemes(page, options, times));
  const film = sideBySide(reels, size);
  const gif = encodeGif(film, options.fps);
  mkdirSync(dirname(options.out), { recursive: true });
  writeFileSync(options.out, gif);
  return { path: options.out, width: film.width, height: film.height, frames: film.count, bytes: gif.length };
}

// One reel per scheme, all of the same area: the one found in the first scheme, in device pixels. It is looked for
// in each scheme all the same, as that scrolls the element into view.
async function filmSchemes(
  page: HeadlessPage,
  options: ClipOptions,
  times: number[],
): Promise<{ reels: Frame[][]; size: Size }> {
  const reels: Frame[][] = [];
  let area: Rect | null | undefined;
  for (const scheme of options.schemes) {
    await loadPage(page, { ...options, dark: scheme === 'dark' });
    if (options.before) await evaluate(page, options.before);
    await installPlayer(page);
    const found = await areaToFilm(page, options, times);
    if (area === undefined) area = found;
    reels.push(await film(page, times, area && inDevicePixels(area, options.scale)));
  }
  const viewport = { width: options.width * options.scale, height: options.height * options.scale };
  return { reels, size: area ? inDevicePixels(area, options.scale) : viewport };
}

// Chrome captures a part of the page by changing the emulated viewport for the time of the capture, a frame that
// may never come: the viewport is captured whole, and cropped here right away. Without an area, frames stay PNG
// until the encoder reads them: decoded, a whole viewport per frame would not fit in memory.
async function film(page: HeadlessPage, times: number[], area: Rect | null): Promise<Frame[]> {
  const frames: Frame[] = [];
  for (const time of times) {
    await seek(page, time);
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    const png = Buffer.from(data, 'base64');
    if (area) {
      const pixels = crop(decodePng(png), area);
      frames.push(() => pixels);
    } else frames.push(() => decodePng(png).data);
  }
  return frames;
}

// In CSS pixels of the viewport, null for all of it.
async function areaToFilm(page: HeadlessPage, options: ClipOptions, times: number[]): Promise<Rect | null> {
  if (options.area === null) return null;
  if ('rect' in options.area) return insideViewport(options.area.rect, options);
  const { selector } = options.area;
  const box = await measure(page, selector, times);
  if (!box) throw new StripbayError('not_found', `No element matches --selector ${selector}`);
  return around(box, selector, options);
}

function insideViewport(rect: Rect, viewport: Size): Rect {
  if (rect.x + rect.width > viewport.width || rect.y + rect.height > viewport.height) {
    const size = `${viewport.width}x${viewport.height}`;
    throw new StripbayError('invalid', `--clip goes past the viewport (${size}): make it smaller or --size larger`);
  }
  return rect;
}

// The box with a margin, kept inside the viewport.
function around(box: ElementBox, selector: string, viewport: Size): Rect {
  if (box.right <= box.left || box.bottom <= box.top) {
    throw new StripbayError('invalid', `The element of --selector ${selector} has no size: is it displayed?`);
  }
  const left = Math.max(0, Math.floor(box.left - MARGIN));
  const top = Math.max(0, Math.floor(box.top - MARGIN));
  const right = Math.min(viewport.width, Math.ceil(box.right + MARGIN));
  const bottom = Math.min(viewport.height, Math.ceil(box.bottom + MARGIN));
  if (right <= left || bottom <= top) {
    throw new StripbayError('invalid', `The element of --selector ${selector} is outside the viewport`);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function inDevicePixels(rect: Rect, scale: number): Rect {
  return { x: rect.x * scale, y: rect.y * scale, width: rect.width * scale, height: rect.height * scale };
}

// Evenly spaced from 0, the last one a frame before durationMs: a duration that is a multiple of the period of
// an animation loops without a jump.
function frameTimes(durationMs: number, fps: number): number[] {
  const count = Math.max(1, Math.round((durationMs * fps) / 1000));
  return Array.from({ length: count }, (_, index) => (index * 1000) / fps);
}

// The reels next to each other, left to right.
function sideBySide(reels: Frame[][], size: Size): Film {
  const width = size.width * reels.length;
  const count = Math.min(...reels.map((reel) => reel.length));
  const frame = (index: number) => {
    const images = reels.map((reel) => frameOf(reel, index)());
    const [only] = images;
    return only && images.length === 1 ? only : join(images, size);
  };
  return { width, height: size.height, count, frame };
}

function crop(image: Rgba, area: Rect): Uint8Array {
  const out = new Uint8Array(area.width * area.height * 4);
  for (let y = 0; y < area.height; y++) {
    const from = ((area.y + y) * image.width + area.x) * 4;
    out.set(image.data.subarray(from, from + area.width * 4), y * area.width * 4);
  }
  return out;
}

function join(images: Uint8Array[], size: Size): Uint8Array {
  const stride = size.width * 4;
  const out = new Uint8Array(stride * images.length * size.height);
  images.forEach((image, index) => {
    for (let y = 0; y < size.height; y++) {
      out.set(image.subarray(y * stride, (y + 1) * stride), (y * images.length + index) * stride);
    }
  });
  return out;
}

function frameOf(reel: Frame[], index: number): Frame {
  const frame = reel[index];
  if (!frame) throw new Error(`Missing frame ${index}`);
  return frame;
}
