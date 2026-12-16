import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { encodeGif, type Film } from '../../src/shot/gif';
import { evaluate, loadPage, withHeadlessPage, type HeadlessPage } from '../../src/shot/page';
import { decodePng, encodePng } from '../../src/shot/png';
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

// A capture of the viewport, and when it was taken, in ms from the start of the scene.
interface Shot {
  at: number;
  png: Buffer;
}

const RectSchema = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });

const BUDGET_MS = 10 * 60_000;
const SETTLE_MS = 1500; // for a page to fetch its data and draw
const FPS = 15;
const MOVE_STEP_MS = 16;
const MOVE_MS_PER_PX = 1.1;
const KEY_MS = 34;
const BROWSER_BARS = 240; // taken off the height of a headless window for bars it does not draw, and more
const WAIT_STEP_MS = 50;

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

// A GIF of the frame while the scene plays, in real time, with its border. The page is filmed at scale 1.
export async function film(studio: Studio, out: string, frame: Rect, scene: () => Promise<void>): Promise<void> {
  const shots = await record(studio.page, scene);
  save(out, encodeGif(reel(shots, frame), FPS));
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
export async function waitFor(studio: Studio, target: Target, timeoutMs = 15_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await isThere(studio, target))) {
    if (performance.now() > deadline) throw new Error(`${JSON.stringify(target)} did not show in ${timeoutMs} ms`);
    await rest(WAIT_STEP_MS);
  }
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

export async function pressEnter(studio: Studio): Promise<void> {
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await studio.page.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key });
  await studio.page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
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

async function isThere(studio: Studio, target: Target): Promise<boolean> {
  const { css, text } = typeof target === 'string' ? { css: target, text: '' } : target;
  const script = `window.__studio.box(${JSON.stringify(css)}, ${JSON.stringify(text)}) !== null`;
  return (await evaluate(studio.page, script)) === true;
}

// Where the pointer waits before a scene: under the viewport.
function offStage(view: Size): Point {
  return { x: view.width / 2, y: view.height + 40 };
}

// Captures the viewport as fast as the browser gives it, until the scene is over.
async function record(page: HeadlessPage, scene: () => Promise<void>): Promise<Shot[]> {
  const shots: Shot[] = [];
  const start = performance.now();
  const over = scene().then(() => null);
  let rolling: Shot | null;
  do {
    const shot = capture(page, start);
    rolling = await Promise.race([over, shot]); // null once the scene is over
    shots.push(await shot);
  } while (rolling);
  return shots;
}

async function capture(page: HeadlessPage, start: number): Promise<Shot> {
  const at = performance.now() - start;
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
  return { at, png: Buffer.from(data, 'base64') };
}

// The shots at a steady pace, cropped to the frame and bordered: each frame of the film is the last shot taken by
// its time.
function reel(shots: Shot[], frame: Rect): Film {
  const last = shots.at(-1);
  if (!last) throw new Error('The scene was over before the first capture');
  const count = Math.max(1, Math.round((last.at * FPS) / 1000));
  let developed: { shot: Shot; pixels: Uint8Array } | undefined;
  const frameAt = (index: number) => {
    const shot = shots.findLast((candidate) => candidate.at <= (index * 1000) / FPS) ?? last;
    if (developed?.shot !== shot) developed = { shot, pixels: crop(shot.png, frame) };
    return developed.pixels;
  };
  return { width: frame.width, height: frame.height, count, frame: frameAt };
}

function crop(png: Buffer, frame: Rect): Uint8Array {
  const image = decodePng(png);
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
