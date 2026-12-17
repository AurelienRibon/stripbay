import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { encodeGif, type Film } from '../../src/shot/gif';
import { evaluate, loadPage, withHeadlessPage, type HeadlessPage } from '../../src/shot/page';
import { decodePng, encodePng } from '../../src/shot/png';
import { atPace, discard, shoot, type Footage } from '../film/camera';
import { drawBorder } from './border';
import { POINTER } from './pointer';

// A page of the demo to photograph, and to film while a pointer and a keyboard play a scene on it: what a visitor
// would see over the shoulder of someone using Stripbay. The pointer and the keys are the browser's own, so the
// page answers them as it does a person (hover, focus, shortcuts).

export interface Studio {
  page: HeadlessPage;
  base: string; // URL of the demo server
  view: Size;
  scale: number; // device pixels per CSS pixel of the page it shows
  pointer: Point; // where the pointer is, in CSS pixels of the viewport
}

// An element of the page: a selector, or the first match of it that holds the text.
export type Target = string | { css: string; text: string };

export type Rect = z.infer<typeof RectSchema>;

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

interface Look {
  dark?: boolean;
  scale?: number; // device pixels per CSS pixel: 2 for a still, 1 for a film
}

const RectSchema = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });

const BUDGET_MS = 10 * 60_000;
const SETTLE_MS = 1500; // for a page to fetch its data and draw
const FPS = 50; // a frame every 2 hundredths of a second, the shortest delay browsers play a GIF at
const MOVE_STEP_MS = 16;
const MOVE_MS_PER_PX = 1.1;
const KEY_MS = 34;
const BROWSER_BARS = 240; // taken off the height of a headless window for bars it does not draw, and more
const WAIT_STEP_MS = 50;
const WAIT_MS = 15_000;

export function inStudio<T>(base: string, view: Size, work: (studio: Studio) => Promise<T>): Promise<T> {
  const task = { label: 'README media', budgetMs: BUDGET_MS };
  return withHeadlessPage(view, task, (page) => work({ page, base, view, scale: 1, pointer: offStage(view) }));
}

// A studio whose browser draws at `scale` device pixels per CSS pixel from its start, for a film recorded as the
// browser paints (scripts/film/camera.ts): Chrome screencasts at the scale it started with, never at an emulated
// one. Its window is taller than the view, so that no part of the view hides under its bars.
export function inFilmStudio<T>(
  base: string,
  view: Size,
  scale: number,
  work: (studio: Studio) => Promise<T>,
): Promise<T> {
  const flags = [`--force-device-scale-factor=${scale}`, `--window-size=${view.width},${view.height + BROWSER_BARS}`];
  const task = { label: 'Film', budgetMs: BUDGET_MS, flags };
  return withHeadlessPage(view, task, (page) => work({ page, base, view, scale, pointer: offStage(view) }));
}

// Opens a page of the demo, with the pointer of the scenes waiting under the viewport.
export async function visit(studio: Studio, path: string, look: Look = {}): Promise<void> {
  const { page, base, view } = studio;
  studio.scale = look.scale ?? 1;
  await loadPage(page, {
    url: base + path,
    ...view,
    scale: studio.scale,
    dark: look.dark ?? false,
    waitMs: SETTLE_MS,
  });
  await evaluate(page, POINTER);
  studio.pointer = offStage(view);
}

// A PNG of the frame, or of the whole viewport, with its border.
export async function still(studio: Studio, out: string, frame?: Rect): Promise<void> {
  const clip = frame ? { clip: { ...frame, scale: 1 } } : {};
  const { data } = await studio.page.send('Page.captureScreenshot', { format: 'png', ...clip });
  const image = decodePng(Buffer.from(data, 'base64'));
  drawBorder(image, studio.scale);
  save(out, encodePng(image));
}

// A GIF of the frame while the scene plays, as the browser paints it, with its border. The studio films at scale 1
// (inFilmStudio): a GIF shows each CSS pixel as one pixel of the image.
export async function film(studio: Studio, out: string, frame: Rect, scene: () => Promise<void>): Promise<void> {
  const footage = await shoot(studio, 'png', scene);
  try {
    save(out, encodeGif(reel(footage, frame), FPS, { fold: true }));
  } finally {
    discard(footage);
  }
}

// Where the element is in the viewport, grown by the margin.
export async function boxOf(studio: Studio, target: Target, margin = 0): Promise<Rect> {
  const box = await layoutOf(studio, target);
  const left = Math.max(0, Math.floor(box.x - margin));
  const top = Math.max(0, Math.floor(box.y - margin));
  const right = Math.min(studio.view.width, Math.ceil(box.x + box.width + margin));
  const bottom = Math.min(studio.view.height, Math.ceil(box.y + box.height + margin));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

// Waits for the element to show in the page, as the app draws it: the scene goes on from there.
export function waitFor(studio: Studio, target: Target, timeoutMs = WAIT_MS): Promise<void> {
  return waitUntil(() => isThere(studio, target), `${JSON.stringify(target)} did not show`, timeoutMs);
}

// Waits for the element to leave the page.
export function waitForGone(studio: Studio, target: Target, timeoutMs = WAIT_MS): Promise<void> {
  const gone = async () => !(await isThere(studio, target));
  return waitUntil(gone, `${JSON.stringify(target)} did not leave`, timeoutMs);
}

// The row of a ticket in the list of an app, in a group of statuses (web/src/app/groups.ts).
export function rowIn(group: string, ticketId: string): Target {
  return `section[data-group="${group}"] a[href="/t/${ticketId}"]`;
}

export async function click(studio: Studio, target: Target): Promise<void> {
  await point(studio, target);
  await rest(180);
  await mouse(studio, 'mousePressed');
  await rest(70);
  await mouse(studio, 'mouseReleased');
  await rest(250);
}

// Types into the focused field, at the pace of someone who knows what to write.
export async function type(studio: Studio, text: string): Promise<void> {
  for (const [index, char] of [...text].entries()) {
    await studio.page.send('Input.insertText', { text: char });
    await rest(KEY_MS + (index % 3) * 12);
  }
}

// Runs a script in the page, to set a scene: nothing a visitor should see happen.
export async function arrange(studio: Studio, script: string): Promise<void> {
  await evaluate(studio.page, script);
}

export function rest(ms: number): Promise<void> {
  return Bun.sleep(ms);
}

// Glides the pointer to the middle of the element.
export async function point(studio: Studio, target: Target): Promise<void> {
  const box = await boxOf(studio, target);
  await glide(studio, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
}

// Glides the pointer to a point of the viewport, in CSS pixels.
export async function glide(studio: Studio, to: Point): Promise<void> {
  const from = studio.pointer;
  const steps = Math.max(8, Math.round((Math.hypot(to.x - from.x, to.y - from.y) * MOVE_MS_PER_PX) / MOVE_STEP_MS));
  for (let step = 1; step <= steps; step++) {
    const eased = easeInOut(step / steps);
    studio.pointer = { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased };
    await mouse(studio, 'mouseMoved');
    await rest(MOVE_STEP_MS);
  }
}

// Scrolls the page under the pointer by `dy` CSS pixels, down when positive, as a trackpad does: small steps that
// slow down at the end.
export async function scroll(studio: Studio, dy: number, ms = 600): Promise<void> {
  const steps = Math.max(1, Math.round(ms / MOVE_STEP_MS));
  let done = 0;
  for (let step = 1; step <= steps; step++) {
    const to = Math.round(dy * easeOut(step / steps));
    const wheel = { type: 'mouseWheel', ...studio.pointer, deltaX: 0, deltaY: to - done };
    await studio.page.send('Input.dispatchMouseEvent', wheel);
    done = to;
    await rest(MOVE_STEP_MS);
  }
}

// How far the element is below the top of the viewport, in CSS pixels: negative when it starts above.
export async function topOf(studio: Studio, target: Target): Promise<number> {
  return (await layoutOf(studio, target)).y;
}

// Where the element is laid out, relative to the viewport, in or out of it.
async function layoutOf(studio: Studio, target: Target): Promise<Rect> {
  const { css, text } = typeof target === 'string' ? { css: target, text: '' } : target;
  const script = `window.__studio.box(${JSON.stringify(css)}, ${JSON.stringify(text)})`;
  const box = RectSchema.nullable().parse(await evaluate(studio.page, script));
  if (!box) throw new Error(`No element matches ${JSON.stringify(target)}`);
  return box;
}

async function waitUntil(done: () => Promise<boolean>, failure: string, timeoutMs: number): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await done())) {
    if (performance.now() > deadline) throw new Error(`${failure} in ${timeoutMs} ms`);
    await rest(WAIT_STEP_MS);
  }
}

async function isThere(studio: Studio, target: Target): Promise<boolean> {
  const { css, text } = typeof target === 'string' ? { css: target, text: '' } : target;
  const script = `window.__studio.box(${JSON.stringify(css)}, ${JSON.stringify(text)}) !== null`;
  return (await evaluate(studio.page, script)) === true;
}

// Where the pointer waits before a scene: under the viewport.
function offStage(view: Size): Point {
  return { x: view.width / 2, y: view.height + 40 };
}

// The footage at a steady pace, cropped to the frame and bordered. A frame shown at several ticks is developed once.
function reel(footage: Footage, frame: Rect): Film {
  const ticks = atPace(footage, FPS);
  let developed: { file: string; pixels: Uint8Array } | undefined;
  const frameAt = (index: number) => {
    const file = ticks[index]?.file;
    if (!file) throw new Error(`No frame ${index} in a film of ${ticks.length}`);
    if (developed?.file !== file) developed = { file, pixels: crop(readFileSync(file), frame) };
    return developed.pixels;
  };
  return { width: frame.width, height: frame.height, count: ticks.length, frame: frameAt };
}

function crop(png: Buffer, frame: Rect): Uint8Array {
  const image = decodePng(png);
  if (frame.x + frame.width > image.width || frame.y + frame.height > image.height) {
    throw new Error(`The frame ${JSON.stringify(frame)} goes past the ${image.width}x${image.height} film`);
  }
  const data = new Uint8Array(frame.width * frame.height * 4);
  for (let y = 0; y < frame.height; y++) {
    const from = ((frame.y + y) * image.width + frame.x) * 4;
    data.set(image.data.subarray(from, from + frame.width * 4), y * frame.width * 4);
  }
  drawBorder({ width: frame.width, height: frame.height, data }, 1, true);
  return data;
}

async function mouse(studio: Studio, type: 'mouseMoved' | 'mousePressed' | 'mouseReleased'): Promise<void> {
  const button = type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 };
  await studio.page.send('Input.dispatchMouseEvent', { type, ...studio.pointer, ...button });
}

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

function save(out: string, bytes: Uint8Array): void {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, bytes);
}
