import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DocketError } from '../core/errors';
import { encodeGif, type Film } from './gif';
import { loadPage, evaluate, withHeadlessPage, type HeadlessPage } from './page';
import { installPlayer, measure, seek, type ElementBox } from './player';
import { decodePng, pngSize, type Rgba } from './png';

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
  const { reels, area } = await withHeadlessPage(options, task, (page) => filmSchemes(page, options, times));
  const film = sideBySide(reels, area && inDevicePixels(area, options.scale));
  const gif = encodeGif(film, options.fps);
  mkdirSync(dirname(options.out), { recursive: true });
  writeFileSync(options.out, gif);
  return { path: options.out, width: film.width, height: film.height, frames: film.count, bytes: gif.length };
}

// One reel of PNG frames of the viewport per scheme, and the area to keep of them: the one found in the first
// scheme. Chrome captures a part of the page by changing the emulated viewport for the time of the capture,
// which may then never come: the frames are cropped here instead.
async function filmSchemes(
  page: HeadlessPage,
  options: ClipOptions,
  times: number[],
): Promise<{ reels: Uint8Array[][]; area: Rect | null }> {
  const reels: Uint8Array[][] = [];
  let area: Rect | null | undefined;
  for (const scheme of options.schemes) {
    await loadPage(page, { ...options, dark: scheme === 'dark' });
    if (options.before) await evaluate(page, options.before);
    await installPlayer(page);
    if (area === undefined) area = await areaToFilm(page, options, times);
    reels.push(await film(page, times));
  }
  return { reels, area: area ?? null };
}

async function film(page: HeadlessPage, times: number[]): Promise<Uint8Array[]> {
  const frames: Uint8Array[] = [];
  for (const time of times) {
    await seek(page, time);
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    frames.push(Buffer.from(data, 'base64'));
  }
  return frames;
}

// In CSS pixels of the viewport, null for all of it.
async function areaToFilm(page: HeadlessPage, options: ClipOptions, times: number[]): Promise<Rect | null> {
  if (options.area === null) return null;
  if ('rect' in options.area) return insideViewport(options.area.rect, options);
  const { selector } = options.area;
  const box = await measure(page, selector, times);
  if (!box) throw new DocketError('not_found', `No element matches --selector ${selector}`);
  return around(box, selector, options);
}

function insideViewport(rect: Rect, viewport: Size): Rect {
  if (rect.x + rect.width > viewport.width || rect.y + rect.height > viewport.height) {
    const size = `${viewport.width}x${viewport.height}`;
    throw new DocketError('invalid', `--clip goes past the viewport (${size}): make it smaller or --size larger`);
  }
  return rect;
}

// The box with a margin, kept inside the viewport.
function around(box: ElementBox, selector: string, viewport: Size): Rect {
  if (box.right <= box.left || box.bottom <= box.top) {
    throw new DocketError('invalid', `The element of --selector ${selector} has no size: is it displayed?`);
  }
  const left = Math.max(0, Math.floor(box.left - MARGIN));
  const top = Math.max(0, Math.floor(box.top - MARGIN));
  const right = Math.min(viewport.width, Math.ceil(box.right + MARGIN));
  const bottom = Math.min(viewport.height, Math.ceil(box.bottom + MARGIN));
  if (right <= left || bottom <= top) {
    throw new DocketError('invalid', `The element of --selector ${selector} is outside the viewport`);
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

// The reels next to each other, left to right, each cropped to the area (device pixels), decoded frame by frame.
function sideBySide(reels: Uint8Array[][], area: Rect | null): Film {
  const size = area ?? pngSize(frameOf(reels[0] ?? [], 0));
  const width = size.width * reels.length;
  const count = Math.min(...reels.map((reel) => reel.length));
  const frame = (index: number) => {
    const images = reels.map((reel) => decodePng(frameOf(reel, index)));
    return compose(images, area ?? { x: 0, y: 0, ...size }, width);
  };
  return { width, height: size.height, count, frame };
}

// The area of each image, next to each other on one row of the given width.
function compose(images: Rgba[], area: Rect, width: number): Uint8Array {
  const out = new Uint8Array(width * area.height * 4);
  images.forEach((image, index) => {
    for (let y = 0; y < area.height; y++) {
      const from = ((area.y + y) * image.width + area.x) * 4;
      out.set(image.data.subarray(from, from + area.width * 4), (y * width + index * area.width) * 4);
    }
  });
  return out;
}

function frameOf(reel: Uint8Array[], index: number): Uint8Array {
  const frame = reel[index];
  if (!frame) throw new Error(`Missing frame ${index}`);
  return frame;
}
