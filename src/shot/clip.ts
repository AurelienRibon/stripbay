import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { StripbayError } from '../core/errors';
import { encodeGif, type Film } from './gif';
import { encodeMp4, findFfmpeg } from './mp4';
import { findPops, MOTION_FPS, sampleOf, type Box, type Burst, type Sample } from './motion';
import { loadPage, evaluate, withHeadlessPage, type HeadlessPage } from './page';
import { installPlayer, measure, seek, type ElementBox } from './player';
import { decodePng, type Rgba } from './png';

export interface ClipOptions {
  url: string;
  out: string; // absolute path of the file to write
  format: ClipFormat;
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

// mp4 to attach to a ticket: light, and played without holding the page back. gif where only an image shows, as
// on GitHub.
export type ClipFormat = 'mp4' | 'gif';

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
  pops: Pop[] | null; // null for a clip too short to tell
}

// Something that changes at once, in frames of the clip.
export interface Pop {
  frame: number; // the first one that shows it
  timeMs: number; // of that frame
  from: number; // the frames to look at, from the one before it to the one after
  to: number;
  box: Box; // in the area filmed, of the first scheme
  share: number; // of that area, 0 to 1
}

// What to film in a scheme, in order.
interface Plan {
  scheme: Scheme;
  shots: Shot[];
}

// What to capture at a time of the clip: a frame of the file, a sample of the measure, or both.
interface Shot {
  time: number;
  inFile: boolean;
  measured: boolean;
}

const MARGIN = 24; // CSS pixels around the element of a selector
const SETUP_BUDGET_MS = 20_000; // per scheme, to start the browser and load the page
const FRAME_BUDGET_MS = 1000;

// Films the page frame by frame with its animations played by hand, so the time a capture takes never shows in
// the motion, and encodes the frames into a file that loops. The first scheme is also measured at MOTION_FPS,
// whatever the fps of the file, for the pops a viewer would miss in it.
export async function takeClip(options: ClipOptions): Promise<Clip> {
  const encode = encoderOf(options);
  const plans = options.schemes.map((scheme, index) => ({ scheme, shots: shotsOf(options, index === 0) }));
  const task = { label: 'Clip', budgetMs: budgetOf(plans, options) };
  const { reels, samples, size } = await withHeadlessPage(options, task, (page) => filmSchemes(page, options, plans));
  const film = sideBySide(reels, size);
  mkdirSync(dirname(options.out), { recursive: true });
  const written = await encode(film);
  const pops = findPops(samples)?.map((burst) => popInFile(burst, options.fps, film.count)) ?? null;
  return { path: options.out, ...written, frames: film.count, bytes: statSync(options.out).size, pops };
}

// What writes the film at options.out and returns its size. A format that cannot be written fails here, before
// the page is filmed.
function encoderOf(options: ClipOptions): (film: Film) => Promise<Size> {
  if (options.format === 'gif') {
    return async (film) => {
      writeFileSync(options.out, encodeGif(film, options.fps));
      return { width: film.width, height: film.height };
    };
  }
  const ffmpeg = findFfmpeg();
  return (film) => encodeMp4(film, options.fps, options.out, ffmpeg);
}

// One reel per scheme, all of the same area: the one found in the first scheme, in device pixels. It is looked for
// in each scheme all the same, as that scrolls the element into view. The samples are those of the first scheme.
async function filmSchemes(
  page: HeadlessPage,
  options: ClipOptions,
  plans: Plan[],
): Promise<{ reels: Frame[][]; samples: Sample[]; size: Size }> {
  const reels: Frame[][] = [];
  const samples: Sample[] = [];
  let area: Rect | null | undefined;
  for (const { scheme, shots } of plans) {
    await loadPage(page, { ...options, dark: scheme === 'dark' });
    if (options.before) await evaluate(page, options.before);
    await installPlayer(page);
    const found = await areaToFilm(page, options, timesInFile(shots));
    if (area === undefined) area = found;
    const reel = await film(page, shots, area && inDevicePixels(area, options.scale));
    reels.push(reel.frames);
    samples.push(...reel.samples);
  }
  const viewport = { width: options.width * options.scale, height: options.height * options.scale };
  return { reels, samples, size: area ? inDevicePixels(area, options.scale) : viewport };
}

// Chrome captures a part of the page by changing the emulated viewport for the time of the capture, a frame that
// may never come: the viewport is captured whole, and cropped here right away. Without an area, frames stay PNG
// until the encoder reads them: decoded, a whole viewport per frame would not fit in memory.
async function film(
  page: HeadlessPage,
  shots: Shot[],
  area: Rect | null,
): Promise<{ frames: Frame[]; samples: Sample[] }> {
  const frames: Frame[] = [];
  const samples: Sample[] = [];
  for (const shot of shots) {
    await seek(page, shot.time);
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    const png = Buffer.from(data, 'base64');
    const image = area ? crop(decodePng(png), area) : null;
    if (shot.measured) samples.push(sampleOf(image ?? decodePng(png)));
    if (shot.inFile) frames.push(image ? () => image.data : () => decodePng(png).data);
  }
  return { frames, samples };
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

// The times of the file and, when measured, of the measure, in order. A time on both is the same number: each is a
// whole number of milliseconds divided by its fps.
function shotsOf(options: ClipOptions, measured: boolean): Shot[] {
  const inFile = new Set(frameTimes(options.durationMs, options.fps));
  const inMeasure = new Set(measured ? frameTimes(options.durationMs, MOTION_FPS) : []);
  return [...new Set([...inFile, ...inMeasure])]
    .toSorted((a, b) => a - b)
    .map((time) => ({ time, inFile: inFile.has(time), measured: inMeasure.has(time) }));
}

function budgetOf(plans: Plan[], options: ClipOptions): number {
  const shots = plans.reduce((total, plan) => total + plan.shots.length, 0);
  return plans.length * (SETUP_BUDGET_MS + options.waitMs) + shots * FRAME_BUDGET_MS;
}

function timesInFile(shots: Shot[]): number[] {
  return shots.filter((shot) => shot.inFile).map((shot) => shot.time);
}

// A pop of the measure in frames of the file: the first one that shows the change, and those to look at, from the
// last one before it to the one after it settled.
function popInFile(burst: Burst, fps: number, count: number): Pop {
  const frameAt = (sample: number, round: (value: number) => number) =>
    Math.min(count - 1, round((sample * fps) / MOTION_FPS));
  const frame = frameAt(burst.first, Math.ceil);
  return {
    frame,
    timeMs: (frame * 1000) / fps,
    from: frameAt(burst.first - 1, Math.floor),
    to: Math.min(count - 1, frameAt(burst.last, Math.ceil) + 1),
    box: burst.box,
    share: burst.share,
  };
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

function crop(image: Rgba, area: Rect): Rgba {
  const out = new Uint8Array(area.width * area.height * 4);
  for (let y = 0; y < area.height; y++) {
    const from = ((area.y + y) * image.width + area.x) * 4;
    out.set(image.data.subarray(from, from + area.width * 4), y * area.width * 4);
  }
  return { width: area.width, height: area.height, data: out };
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
