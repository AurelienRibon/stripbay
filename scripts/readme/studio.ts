import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { evaluate, loadPage, withHeadlessPage, type HeadlessPage } from '../../src/shot/page';
import { decodePng, encodePng } from '../../src/shot/png';
import { cutAt, develop, render } from '../film/camera';
import { PAGE_CLOCK, REAL_CLOCK, type Clock } from '../film/clock';
import { drawBorder } from './border';
import { MARK_MS, POINTER } from './pointer';

// A page of the demo to photograph, and to film while a pointer and a keyboard play a scene on it: what a visitor
// would see over the shoulder of someone using Stripbay. The pointer and the keys are the browser's own, so the
// page answers them as it does a person (hover, focus, shortcuts).

export interface Studio {
  page: HeadlessPage;
  base: string; // URL of the demo server
  view: Size;
  scale: number; // device pixels per CSS pixel of the page it shows
  pointer: Point; // where the pointer is, in CSS pixels of the viewport
  clock: Clock; // the time the gestures take: real, or the time of the film being rendered frame by frame
  // When a camera looks at the page (film/desk.ts): draws the pointer at that point, and says where the picture shows it.
  lens?: Lens;
}

type Lens = (point: Point) => Promise<Point>;

type MouseGesture = 'mouseMoved' | 'mousePressed' | 'mouseReleased';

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
  scale?: number; // device pixels per CSS pixel, the studio's own when not given
}

const RectSchema = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });

const BUDGET_MS = 10 * 60_000;
const SETTLE_MS = 1500; // for a page to fetch its data and draw
const FPS = 60;
const MOVE_STEP_MS = 16;
const MOVE_MS_PER_PX = 1.1;
const MIN_MOVE_MS = 8 * MOVE_STEP_MS;
const KEY_MS = 46;
const UNEVEN = [0, -0.25, 0]; // where each key of three falls off the steady beat, in keys: gaps of 0.75, 1.25 and 1
const BROWSER_BARS = 240; // taken off the height of a headless window for bars it does not draw, and more
const WAIT_STEP_MS = 50;
const MARK_MARGIN = 8;
const WAIT_MS = 15_000;
const LATE_MS = 50;

export function inStudio<T>(base: string, view: Size, work: (studio: Studio) => Promise<T>): Promise<T> {
  const task = { label: 'README media', budgetMs: BUDGET_MS };
  return withHeadlessPage(view, task, (page) => work({ page, base, view, scale: 1, ...atRest(view) }));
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
  return withHeadlessPage(view, task, (page) => work({ page, base, view, scale, ...atRest(view) }));
}

// The pages visited from now on keep their time on a clock of their own (film/clock.ts), for a film. It runs in real
// time until the film starts.
export async function keepTime(studio: Studio): Promise<void> {
  await studio.page.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_CLOCK });
}

// Opens a page of the demo, with the pointer of the scenes waiting under the viewport.
export async function visit(studio: Studio, path: string, look: Look = {}): Promise<void> {
  const { page, base, view } = studio;
  studio.scale = look.scale ?? studio.scale;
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

// An MP4 of the frame while the scene plays, and its poster: `out` is the path of both without their ending, .mp4 and
// -poster.png. It is rendered frame by frame on the clock of a page that keeps its time (keepTime), at 60 frames a
// second: each frame shows the page at its time, however long the browser takes to paint it. The gestures of the
// scene take the time of the film. It keeps the scale of the studio (inFilmStudio). A film that loops gives its
// length, `loopMs`: it is cut at it, and the scene lasts that long at least.
export async function film(
  studio: Studio,
  out: string,
  frame: Rect,
  scene: () => Promise<void>,
  loopMs: number | null = null,
): Promise<void> {
  const shot = await render(studio, FPS, scene);
  const footage = loopMs === null ? shot : cutAt(shot, loopMs / 1000);
  const print = { fps: FPS, frame: scaled(frame, studio.scale), poster: `${out}-poster.png`, maxMbps: null };
  await develop(footage, `${out}.mp4`, print);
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

// Waits for the element to show in the page, as the app draws it: the scene goes on from there. The time of the
// studio goes by meanwhile, the deadline is in real time.
export function waitFor(studio: Studio, target: Target, timeoutMs = WAIT_MS): Promise<void> {
  return waitUntil(studio, () => isThere(studio, target), `${JSON.stringify(target)} did not show`, timeoutMs);
}

// Waits for the element to leave the page.
export function waitForGone(studio: Studio, target: Target, timeoutMs = WAIT_MS): Promise<void> {
  const gone = async () => !(await isThere(studio, target));
  return waitUntil(studio, gone, `${JSON.stringify(target)} did not leave`, timeoutMs);
}

// The row of a ticket in the list of an app, in a group of statuses (web/src/app/groups.ts).
export function rowIn(group: string, ticketId: string): string {
  return `section[data-group="${group}"] a[href="/t/${ticketId}"]`;
}

export async function click(studio: Studio, target: Target): Promise<void> {
  await point(studio, target);
  await pass(studio, 180);
  await mouse(studio, 'mousePressed');
  await pass(studio, 70);
  await mouse(studio, 'mouseReleased');
  await pass(studio, 250);
}

// Types into the focused field, a key every `msPerKey` on average, in the uneven rhythm of someone who knows what to
// write. The keys due while the page was busy go at once: the text takes its time, whatever the page does.
export async function type(studio: Studio, text: string, msPerKey = KEY_MS): Promise<void> {
  const { clock } = studio;
  const keys = [...text];
  const start = clock.now();
  const dueAt = (index: number) => start + msPerKey * (index + (UNEVEN[index % UNEVEN.length] ?? 0));
  let typed = 0;
  while (typed < keys.length) {
    await clock.pass(Math.max(0, dueAt(typed) - clock.now()));
    let due = typed + 1;
    while (due < keys.length && dueAt(due) <= clock.now()) due++;
    await studio.page.send('Input.insertText', { text: keys.slice(typed, due).join('') });
    typed = due;
  }
}

// Runs a script in the page, to set a scene: nothing a visitor should see happen.
export async function arrange(studio: Studio, script: string): Promise<void> {
  await evaluate(studio.page, script);
}

export function rest(ms: number): Promise<void> {
  return Bun.sleep(ms);
}

// Lets that much time go by on the clock of the studio.
export function pass(studio: Studio, ms: number): Promise<void> {
  return studio.clock.pass(ms);
}

// A clock started now, for a scene timed to the millisecond: `at(ms)` waits until that long after its start, on the
// clock of the studio. A step that ran past it says so, and the scene goes on at once.
export function startClock(studio: Studio): (ms: number) => Promise<void> {
  const { clock } = studio;
  const start = clock.now();
  return async (ms) => {
    const late = clock.now() - (start + ms);
    if (late > LATE_MS) console.warn(`The scene is ${Math.round(late)} ms late on its step at ${ms} ms`);
    await clock.pass(Math.max(0, -late));
  };
}

// Draws a mark around the text of the element, a few pixels out, to point at it as a hand would on a printed page.
// It stays until the next mark.
export async function circle(studio: Studio, target: Target): Promise<void> {
  const script = `window.__studio.circle(${named(target)}, ${MARK_MARGIN})`;
  if ((await evaluate(studio.page, script)) !== true) throw new Error(`No element matches ${JSON.stringify(target)}`);
  await pass(studio, MARK_MS);
}

// The mouse where the pointer is, again: what is under it changed as the camera moved.
export function hover(studio: Studio): Promise<void> {
  return mouse(studio, 'mouseMoved');
}

// Glides the pointer to the middle of the element.
export async function point(studio: Studio, target: Target): Promise<void> {
  const box = await boxOf(studio, target);
  await glide(studio, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
}

// Glides the pointer to a point of the viewport, in CSS pixels, in the time a hand takes for that distance, however
// long the browser takes to follow each step.
export async function glide(studio: Studio, to: Point): Promise<void> {
  const { clock } = studio;
  const from = studio.pointer;
  const ms = Math.max(MIN_MOVE_MS, Math.hypot(to.x - from.x, to.y - from.y) * MOVE_MS_PER_PX);
  const start = clock.now();
  for (let done = 0; done < 1;) {
    await clock.pass(MOVE_STEP_MS);
    done = Math.min(1, (clock.now() - start) / ms);
    const eased = easeInOut(done);
    studio.pointer = { x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased };
    await mouse(studio, 'mouseMoved');
  }
}

// Scrolls the page under the pointer by `dy` CSS pixels, down when positive, as a trackpad does: small steps that
// slow down at the end.
export async function scroll(studio: Studio, dy: number, ms = 600): Promise<void> {
  const steps = Math.max(1, Math.round(ms / MOVE_STEP_MS));
  let done = 0;
  for (let step = 1; step <= steps; step++) {
    const to = Math.round(dy * easeOut(step / steps));
    const at = studio.lens ? await studio.lens(studio.pointer) : studio.pointer;
    const wheel = { type: 'mouseWheel', ...at, deltaX: 0, deltaY: to - done };
    await studio.page.send('Input.dispatchMouseEvent', wheel);
    done = to;
    await pass(studio, MOVE_STEP_MS);
  }
}

// How far the element is below the top of the viewport, in CSS pixels: negative when it starts above.
export async function topOf(studio: Studio, target: Target): Promise<number> {
  return (await layoutOf(studio, target)).y;
}

// Where the element is laid out, relative to the viewport, in or out of it.
async function layoutOf(studio: Studio, target: Target): Promise<Rect> {
  const box = RectSchema.nullable().parse(await evaluate(studio.page, `window.__studio.box(${named(target)})`));
  if (!box) throw new Error(`No element matches ${JSON.stringify(target)}`);
  return box;
}

async function waitUntil(
  studio: Studio,
  done: () => Promise<boolean>,
  failure: string,
  timeoutMs: number,
): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await done())) {
    if (performance.now() > deadline) throw new Error(`${failure} in ${timeoutMs} ms`);
    await pass(studio, WAIT_STEP_MS);
  }
}

async function isThere(studio: Studio, target: Target): Promise<boolean> {
  return (await evaluate(studio.page, `window.__studio.box(${named(target)}) !== null`)) === true;
}

// The element, as the arguments of the studio's script in the page (pointer.ts).
function named(target: Target): string {
  const { css, text } = typeof target === 'string' ? { css: target, text: '' } : target;
  return `${JSON.stringify(css)}, ${JSON.stringify(text)}`;
}

// A studio before a scene: the pointer waits under the viewport, on the real clock.
function atRest(view: Size): Pick<Studio, 'pointer' | 'clock'> {
  return { pointer: offStage(view), clock: REAL_CLOCK };
}

// Where the pointer waits before a scene: under the viewport.
function offStage(view: Size): Point {
  return { x: view.width / 2, y: view.height + 40 };
}

function scaled(frame: Rect, scale: number): Rect {
  const { x, y, width, height } = frame;
  return { x: x * scale, y: y * scale, width: width * scale, height: height * scale };
}

// Out of the viewport, the browser takes no move of the mouse: the pointer is drawn there all the same, and glides in
// and out of the frame. The mouse stays at its last place in the viewport.
async function mouse(studio: Studio, type: MouseGesture): Promise<void> {
  if (studio.lens) return mouseUnderLens(studio, studio.lens, type);
  const { x, y } = studio.pointer;
  if (type === 'mouseMoved' && !isInView(studio.pointer, studio.view)) {
    await evaluate(studio.page, `window.__studio.place(${x}, ${y})`);
    return;
  }
  const button = type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 };
  await studio.page.send('Input.dispatchMouseEvent', { type, ...studio.pointer, ...button });
}

// Where a camera looks, the pointer may be out of the picture: the mouse waits in its corner then, over nothing.
async function mouseUnderLens(studio: Studio, lens: Lens, type: MouseGesture): Promise<void> {
  const at = await lens(studio.pointer);
  const button = type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 };
  const seen = isInView(at, studio.view) ? at : { x: 0, y: 0 };
  await studio.page.send('Input.dispatchMouseEvent', { type, ...seen, ...button });
}

function isInView({ x, y }: Point, view: Size): boolean {
  return x >= 0 && y >= 0 && x < view.width && y < view.height;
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
