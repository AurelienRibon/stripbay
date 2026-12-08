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

// What to film: an element and a margin around it, a rectangle of the page, or the viewport (null).
export type Area = { selector: string } | { rect: Rect } | null;

export type Scheme = 'light' | 'dark';

// In CSS pixels of the page.
export interface Rect {
  x: number;
  y: number;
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
const MAX_STEADY_CAPTURES = 20; // a page moved by timers never shows the same image twice

// Films the page frame by frame with its animations played by hand, so the time a capture takes never shows in
// the motion, and encodes the frames into a GIF that loops.
export async function takeClip(options: ClipOptions): Promise<Clip> {
  const times = frameTimes(options.durationMs, options.fps);
  const perScheme = SETUP_BUDGET_MS + options.waitMs + times.length * FRAME_BUDGET_MS;
  const task = { label: 'Clip', budgetMs: options.schemes.length * perScheme };
  const reels = await withHeadlessPage(options, task, (page) => filmSchemes(page, options, times));
  const film = sideBySide(reels);
  const gif = encodeGif(film, options.fps);
  mkdirSync(dirname(options.out), { recursive: true });
  writeFileSync(options.out, gif);
  return { path: options.out, width: film.width, height: film.height, frames: film.count, bytes: gif.length };
}

// One reel of PNG frames per scheme, all of the same area: the one found in the first scheme.
async function filmSchemes(page: HeadlessPage, options: ClipOptions, times: number[]): Promise<Uint8Array[][]> {
  const reels: Uint8Array[][] = [];
  let area: Rect | null | undefined;
  for (const scheme of options.schemes) {
    await loadPage(page, { ...options, dark: scheme === 'dark' });
    if (options.before) await evaluate(page, options.before);
    await installPlayer(page);
    if (area === undefined) area = await areaToFilm(page, options, times);
    reels.push(await film(page, area, times));
  }
  return reels;
}

async function film(page: HeadlessPage, area: Rect | null, times: number[]): Promise<Uint8Array[]> {
  const frames: Uint8Array[] = [];
  for (const time of times) {
    await seek(page, time);
    frames.push(frames.length === 0 ? await steadyCapture(page, area) : await capture(page, area));
  }
  return frames;
}

// The first captures after a load can show a surface not laid out yet: the page, frozen, is captured until it
// shows the same image twice in a row.
async function steadyCapture(page: HeadlessPage, area: Rect | null): Promise<Buffer> {
  let last = await capture(page, area);
  for (let attempt = 1; attempt < MAX_STEADY_CAPTURES; attempt++) {
    const next = await capture(page, area);
    if (next.equals(last)) break;
    last = next;
  }
  return last;
}

async function capture(page: HeadlessPage, area: Rect | null): Promise<Buffer> {
  const clip = area && { clip: { ...area, scale: 1 } };
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', ...clip });
  return Buffer.from(data, 'base64');
}

// In CSS pixels of the page, null for the viewport.
async function areaToFilm(page: HeadlessPage, options: ClipOptions, times: number[]): Promise<Rect | null> {
  if (options.area === null) return null;
  if ('rect' in options.area) return options.area.rect;
  const { selector } = options.area;
  const box = await measure(page, selector, times);
  if (!box) throw new DocketError('not_found', `No element matches --selector ${selector}`);
  return around(box, selector, options);
}

// The box with a margin, kept inside the viewport.
function around(box: ElementBox, selector: string, viewport: { width: number; height: number }): Rect {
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
  return { x: left + box.scrollX, y: top + box.scrollY, width: right - left, height: bottom - top };
}

// Evenly spaced from 0, the last one a frame before durationMs: a duration that is a multiple of the period of
// an animation loops without a jump.
function frameTimes(durationMs: number, fps: number): number[] {
  const count = Math.max(1, Math.round((durationMs * fps) / 1000));
  return Array.from({ length: count }, (_, index) => (index * 1000) / fps);
}

// The reels next to each other, left to right, decoded frame by frame.
function sideBySide(reels: Uint8Array[][]): Film {
  const sizes = reels.map((reel) => pngSize(frameOf(reel, 0)));
  const width = sizes.reduce((total, size) => total + size.width, 0);
  const height = Math.max(...sizes.map((size) => size.height));
  const count = Math.min(...reels.map((reel) => reel.length));
  const frame = (index: number) =>
    compose(
      reels.map((reel) => decodePng(frameOf(reel, index))),
      width,
      height,
    );
  return { width, height, count, frame };
}

function compose(images: Rgba[], width: number, height: number): Uint8Array {
  const [only] = images;
  if (images.length === 1 && only) return only.data;
  const out = new Uint8Array(width * height * 4);
  let x = 0;
  for (const image of images) {
    const stride = image.width * 4;
    for (let y = 0; y < image.height; y++) {
      out.set(image.data.subarray(y * stride, (y + 1) * stride), (y * width + x) * 4);
    }
    x += image.width;
  }
  return out;
}

function frameOf(reel: Uint8Array[], index: number): Uint8Array {
  const frame = reel[index];
  if (!frame) throw new Error(`Missing frame ${index}`);
  return frame;
}
