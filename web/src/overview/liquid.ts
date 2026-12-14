import { nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import { shrinkOut } from '../app/motion';

// The join of the strip in hand to its sheet. A layer under the strips of the rack draws the strip held: picked,
// it shoots a tab of its own height to the sheet and settles on it, quick, nothing liquid. Let go, it leaves like
// a drop leaves water: the join necks, pinches off, and the strip springs back into the rack while the edge of the
// sheet flattens. Time is read on a Web Animation: a capture that seeks the animations of the page films it frame
// by frame. With reduced motion, a strip is joined or not, nothing moves.
//
// The join follows its strip while the rack moves (rackGlide.ts). A strip that flies is drawn above the rack, then
// in the place it lands in: its join goes with it from one to the next, by the name they share (data-strip-id).
// In hand, the strip flies joined to the sheet. Let go as it takes off, it finishes leaving the sheet on its way.
// One that arrives is joined once its place has opened.
//
// From a component's setup: the strip of the key `held` is joined to the sheet, inside `desk`, which holds the
// layers (data-strip-join under the strips, data-strip-air above them), the strips (data-strip, their key) and the
// sheet (data-strip-sheet). `rack` changes when the rack draws other strips, or the same ones elsewhere: they are
// measured again, as they are when the rack changes size (the edge of the sheet goes with its width), and on every
// frame for as long as something moves.
export function useStripJoin(desk: Ref<HTMLElement | undefined>, held: () => string | null, rack: () => string): void {
  let join: StripJoin | null = null;
  let layer: SVGSVGElement | null = null;
  let frame = 0;
  const sizes = new ResizeObserver(() => follow());

  // The layer comes and goes with the rack: a join drawn in one that is gone is made again, in place.
  function follow(): void {
    const found = desk.value?.querySelector<SVGSVGElement>('[data-strip-join]') ?? null;
    const air = desk.value?.querySelector<SVGSVGElement>('[data-strip-air]') ?? null;
    const sheet = desk.value?.querySelector<HTMLElement>('[data-strip-sheet]') ?? null;
    const fresh = found !== layer;
    if (fresh) {
      join?.dispose();
      layer = found;
      join = found && air && sheet ? stripJoin(found, air, sheet) : null;
      sizes.disconnect();
      if (found) sizes.observe(found); // as large as the rack
    }
    join?.remeasure();
    join?.hold(stripToJoin(), fresh);
    if (!frame && desk.value?.querySelector(MOVING)) frame = requestAnimationFrame(again);
  }

  function again(): void {
    frame = 0;
    follow();
  }

  // The strip held, once it is at rest in the rack or in flight: not while its place opens, nor while the sheet
  // comes along the rack to it, unless it holds to the sheet already.
  function stripToJoin(): HTMLElement | null {
    const key = held();
    const strip = key ? desk.value?.querySelector<HTMLElement>(`[data-strip="${CSS.escape(key)}"]`) : null;
    if (!strip || strip.closest(OPENING)) return null;
    const sheet = desk.value?.querySelector<HTMLElement>('[data-strip-sheet]');
    return 'liquid' in strip.dataset || !sheet || !sheetComing(sheet, strip) ? strip : null;
  }

  onMounted(follow);
  // A tick after the page drew them: the rack places a strip that takes off once it is drawn (glide.ts).
  watch([held, rack], () => void nextTick(follow), { flush: 'post' });
  onBeforeUnmount(() => {
    cancelAnimationFrame(frame);
    sizes.disconnect();
    join?.dispose();
  });
}

// The sheet slides along the rack to the strip (sheetBeside.ts) and does not reach it yet: where they would join, its
// edge is not there, or rounds into a corner.
function sheetComing(sheet: HTMLElement, strip: HTMLElement): boolean {
  if (!sheet.matches(SLIDING)) return false;
  const edge = sheet.getBoundingClientRect();
  const box = strip.getBoundingClientRect();
  const margin = SHEET_CORNER + FLARE;
  return box.top - margin < edge.top || box.bottom + margin > edge.bottom;
}

// The leave hook of a strip's place in the rack: the strip in hand is let go by its join first, then its place
// closes, once the strip has sprung back from the sheet.
export function stripOut(el: Element, done: () => void): void {
  el.setAttribute('data-leaving', '');
  const until = performance.now() + MS.neck + SPRING_BACK_MS;
  const joined = (): boolean => el.querySelector('[data-liquid]') !== null && performance.now() < until;
  if (!joined()) return shrinkOut(el, done);
  lettingGo.value++;
  const wait = (): void => {
    if (joined()) return void requestAnimationFrame(wait);
    lettingGo.value--;
    shrinkOut(el, done);
  };
  requestAnimationFrame(wait);
}

// How many strips are still in the rack for their join to let them go: its group is not empty yet.
export const lettingGo = ref(0);

export interface StripJoin {
  // Joins this strip to the sheet and lets go of the one held before. `still`: with no motion.
  hold: (strip: HTMLElement | null, still?: boolean) => void;
  // The rack or the sheet moved: the strips drawn are measured again, those gone from the page dropped.
  remeasure: () => void;
  dispose: () => void;
}

// `layer` lies under the strips and `air` above them, both at the same place: the first draws a strip of the
// rack, the second one in flight (data-flyer). A strip drawn by them is marked `data-liquid`: it shows through.
export function stripJoin(layer: SVGSVGElement, air: SVGSVGElement, sheet: HTMLElement): StripJoin {
  const blobs = new Map<HTMLElement, Blob>();
  const hand = layer.appendChild(svg('g')); // what the clock runs on
  let clock: Animation | null = null;
  let frame = 0;

  function hold(strip: HTMLElement | null, still = false): void {
    const calm = still || reducedMotion();
    for (const blob of [...blobs.values()]) if (blob.el !== strip) letGo(blob, calm);
    if (!strip || !besideSheet()) return;
    const blob = blobs.get(strip) ?? addBlob(strip);
    const { phase } = blob.motion;
    if (calm) settle(blob);
    else if (phase === 'idle' || phase === 'neck' || phase === 'recoil') rejoin(blob);
  }

  // From where it stands: a neck that still holds closes again, a strip apart reaches out.
  function rejoin(blob: Blob): void {
    if (blob.at.bridge) move(blob, { phase: 'merge', from: blob.at });
    else move(blob, { phase: 'reach', from: blob.at });
  }

  function letGo(blob: Blob, calm: boolean): void {
    const { phase } = blob.motion;
    if (calm || !blob.el.isConnected || phase === 'idle') return drop(blob);
    if (phase === 'neck' || phase === 'recoil') return;
    if (blob.at.bridge) move(blob, { phase: 'neck', from: blob.at });
    else move(blob, { phase: 'recoil', from: blob.at });
  }

  function remeasure(): void {
    for (const blob of [...blobs.values()]) {
      if (!besideSheet() || blob.el.closest(CLOSING) || (!blob.el.isConnected && !moveOn(blob))) drop(blob);
      else {
        blob.box = measure(blob.el);
        if (blob.motion.phase === 'attached') paint(blob, attached(blob.box));
      }
    }
  }

  // Its strip left the page: it goes on with the one drawn in its stead, in flight or landed. False with none.
  function moveOn(blob: Blob): boolean {
    const next = blob.id
      ? layer.parentElement?.querySelector<HTMLElement>(`[data-strip-id="${CSS.escape(blob.id)}"]`)
      : null;
    if (!next || blobs.has(next)) return false;
    blobs.delete(blob.el);
    blob.el = next;
    blobs.set(next, blob);
    layerOf(next).appendChild(blob.group);
    next.dataset.liquid = '';
    return true;
  }

  function dispose(): void {
    cancelAnimationFrame(frame);
    for (const blob of [...blobs.values()]) drop(blob);
    stopClock();
    hand.remove();
  }

  function settle(blob: Blob): void {
    blob.motion = { phase: 'attached' };
    paint(blob, attached(blob.box));
  }

  function move(blob: Blob, to: Step): void {
    blob.motion = { ...to, start: time() };
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function tick(): void {
    const at = time();
    for (const blob of [...blobs.values()]) {
      advance(blob, at);
      if (blobs.has(blob.el) && isMoving(blob.motion)) paint(blob, poseAt(blob.motion, blob.box, at));
    }
    const moving = [...blobs.values()].some((blob) => isMoving(blob.motion));
    frame = moving ? requestAnimationFrame(tick) : 0;
    if (!moving) stopClock();
  }

  // A phase that ran its time hands over to the next one, from the pose it ends on.
  function advance(blob: Blob, at: number): void {
    while (isMoving(blob.motion) && at - blob.motion.start >= MS[blob.motion.phase]) {
      const { motion, box } = blob;
      const end = motion.start + MS[motion.phase];
      const last = poseAt(motion, box, end);
      if (motion.phase === 'merge') return settle(blob);
      if (motion.phase === 'recoil') return drop(blob);
      if (motion.phase === 'reach') {
        blob.motion = { phase: 'merge', from: { bridge: true, dx: last.dx, n: box.hh, flare: 0, mix: 1 }, start: end };
      } else if (last.bridge) {
        const tip = { ...tips(box, last.dx), s: 1, p: 1, bh: box.hh + last.flare };
        blob.motion = { phase: 'recoil', from: { bridge: false, dx: last.dx, mix: 1, ...tip }, start: end };
      }
    }
  }

  function addBlob(el: HTMLElement): Blob {
    const group = layerOf(el).appendChild(svg('g'));
    group.setAttribute('class', 'blob');
    const path = (name: string): SVGPathElement => {
      const node = group.appendChild(svg('path'));
      node.setAttribute('class', name);
      return node;
    };
    const paths = { wallFill: path('wall-fill'), wallEdge: path('wall-edge'), fill: path('fill'), edge: path('edge') };
    const id = el.dataset.stripId ?? null;
    const blob: Blob = { el, id, group, paths, box: measure(el), motion: { phase: 'idle' }, at: AT_REST };
    el.dataset.liquid = '';
    blobs.set(el, blob);
    paint(blob, AT_REST);
    return blob;
  }

  function drop(blob: Blob): void {
    blob.group.remove();
    delete blob.el.dataset.liquid;
    blob.el.style.translate = '';
    blobs.delete(blob.el);
  }

  // The strip, where it stands without its lean, and the edge of the sheet, in the space of the layers, at the
  // middle of their borders.
  function measure(el: HTMLElement): Box {
    const origin = layer.getBoundingClientRect();
    const strip = el.getBoundingClientRect();
    const left = strip.left - origin.left - (parseFloat(el.style.translate) || 0);
    const top = strip.top - origin.top + 0.5;
    const bot = strip.bottom - origin.top - 0.5;
    const line = sheet.clientLeft;
    return {
      xl: left + 0.5,
      xr: left + strip.width - 0.5,
      top,
      bot,
      yc: (top + bot) / 2,
      hh: (bot - top) / 2,
      wall: sheet.getBoundingClientRect().left - origin.left + line / 2,
      line,
    };
  }

  function layerOf(el: HTMLElement): SVGSVGElement {
    return el.closest('[data-flyer]') ? air : layer;
  }

  // On a narrow page the sheet goes under the rack: nothing to join.
  function besideSheet(): boolean {
    return sheet.getBoundingClientRect().left >= layer.getBoundingClientRect().right;
  }

  function time(): number {
    clock ??= hand.animate([{ opacity: 1 }, { opacity: 1 }], { duration: CLOCK_MS });
    return Number(clock.currentTime ?? 0);
  }

  function stopClock(): void {
    clock?.cancel();
    clock = null;
  }

  return { hold, remeasure, dispose };
}

// A phase of the way to the sheet or back, from the pose it starts on.
type Step =
  | { phase: 'reach'; from: Nose }
  | { phase: 'merge'; from: Bridge }
  | { phase: 'neck'; from: Bridge }
  | { phase: 'recoil'; from: Nose };
type Moving = Step & { start: number };
type Motion = { phase: 'idle' | 'attached' } | Moving;

// Where a strip and its join stand. `dx`: how far the strip leans to the sheet. `mix`: how much it is of the sheet,
// from a strip of the rack (0) to a part of the sheet (1).
interface Bridge {
  bridge: true; // it holds to the sheet
  dx: number;
  n: number; // half the thickness of its neck
  flare: number; // how much wider than the strip the join meets the sheet
  mix: number;
}

interface Nose {
  bridge: false; // it is apart from the sheet
  dx: number;
  L: number; // how far its end reaches out of the strip
  B: number; // the bump left on the edge of the sheet
  s: number; // how round its end is, from the corner of a strip (0) to a pill (1)
  p: number; // how pointed its tip and the bump are, where a neck just broke
  bh: number; // half the height of the bump
  mix: number;
}

type Pose = Bridge | Nose;

interface Box {
  xl: number;
  xr: number;
  top: number;
  bot: number;
  yc: number;
  hh: number; // half its height
  wall: number; // the edge of the sheet
  line: number; // the width of that edge
}

interface Blob {
  el: HTMLElement;
  id: string | null; // the name its strip keeps from one place of the rack to another
  group: SVGGElement;
  paths: { wallFill: SVGPathElement; wallEdge: SVGPathElement; fill: SVGPathElement; edge: SVGPathElement };
  box: Box;
  motion: Motion;
  at: Pose;
}

const MS = { reach: 70, merge: 130, neck: 208, recoil: 328 };
const SPRING_BACK_MS = 150; // its neck broken, a strip is back in the rack to the eye: one that leaves goes then
const CLOSING = '[data-leaving].resizing'; // the place of a strip that leaves, once it shrinks: nothing is drawn of it
const SLIDING = '.sliding'; // the sheet on its way along the rack
// What the rack and the sheet show while they move.
export const MOVING = `.resizing, ${SLIDING}, [data-leaving], [data-flyer]`;
export const OPENING = '.resizing, .hidden'; // the place of a strip that arrives, until it is whole
const CLOCK_MS = 600_000; // longer than any run of picks
const CORNER = 5.5; // the corner of a strip, at the middle of its border
const TAPER = 12; // how far inside the strip its liquid end starts
const PULL = 5; // how far the strip held leans to the sheet
const FLARE = 4; // the meniscus where the join meets the sheet
const SHEET_CORNER = 11; // the round of the corners of the sheet
const PINCH = 0.6; // where the neck breaks, from the strip to the sheet
const AT_REST: Nose = { bridge: false, dx: 0, L: 0, B: 0, s: 0, p: 0, bh: 8, mix: 0 };

function isMoving(motion: Motion): motion is Moving {
  return motion.phase !== 'idle' && motion.phase !== 'attached';
}

// Joined at rest: as thick as the strip, leaning on the sheet.
function attached(box: Box): Bridge {
  return { bridge: true, dx: PULL, n: box.hh, flare: FLARE, mix: 1 };
}

function poseAt(motion: Moving, box: Box, at: number): Pose {
  const u = clamp((at - motion.start) / MS[motion.phase]);
  if (motion.phase === 'reach') return reaching(motion.from, box, u);
  if (motion.phase === 'merge') return merging(motion.from, box, u);
  if (motion.phase === 'neck') return necking(motion.from, u);
  return recoiling(motion.from, u);
}

// A tab of the height of the strip shoots to the sheet.
function reaching(from: Nose, box: Box, u: number): Nose {
  const out = 1 - (1 - u) ** 3;
  const dx = lerp(from.dx, PULL * 0.6, out);
  return {
    bridge: false,
    dx,
    L: lerp(from.L, box.wall - box.xr - dx, out),
    B: 0,
    s: from.s * (1 - out),
    p: 0,
    bh: 8,
    mix: out,
  };
}

// The tab landed: the strip leans on the sheet, and the join takes its meniscus.
function merging(from: Bridge, box: Box, u: number): Bridge {
  const settled = 1 - Math.exp(-11 * u) * Math.cos(9 * u) * (1 - u ** 5);
  return {
    bridge: true,
    dx: lerp(from.dx, PULL, settled),
    n: lerp(from.n, box.hh, settled),
    flare: lerp(from.flare, FLARE, settled),
    mix: 1,
  };
}

// The join thins, slowly then all at once, and widens where it holds to the sheet.
function necking(from: Bridge, u: number): Bridge {
  return {
    bridge: true,
    dx: lerp(from.dx, from.dx * 0.25, smooth(u)),
    n: from.n * (1 - u ** 2.2),
    flare: lerp(from.flare, FLARE + 7, smooth(u)),
    mix: 1,
  };
}

// The neck broke: its two ends pull back, the one of the strip into the strip, the other into the sheet.
function recoiling(from: Nose, u: number): Nose {
  const fade = 1 - u ** 6;
  const turn = 2 * Math.PI * u;
  return {
    bridge: false,
    dx: from.dx * Math.exp(-5 * u) * Math.cos(1.2 * turn) * fade,
    L: from.L * Math.max(0, Math.exp(-3.6 * u) * Math.cos(1.35 * turn)) * fade,
    B: from.B * Math.max(0, Math.exp(-4.4 * u) * Math.cos(1.6 * turn)) * fade,
    s: from.s * (1 - smooth((u - 0.4) / 0.6)),
    p: Math.max(0, from.p - u * 6),
    bh: lerp(from.bh, 10, smooth(u)),
    mix: 1 - smooth(u * 1.5),
  };
}

// Where the neck breaks: the length of the end it leaves on the strip, and of the bump it leaves on the sheet.
function tips(box: Box, dx: number): { L: number; B: number } {
  const start = box.xr + dx - TAPER;
  const meet = start + (box.wall - start) * PINCH;
  return { L: meet - box.xr - dx, B: box.wall - meet };
}

function paint(blob: Blob, at: Pose): void {
  blob.at = at;
  blob.el.style.translate = `${f(at.dx)}px`;
  blob.group.style.setProperty('--mix', f(at.mix));
  if (at.bridge) paintBridge(blob, at);
  else paintNose(blob, at);
}

// One outline for the strip and its join, open on the sheet: its fill covers the edge of the sheet there.
function paintBridge({ box, paths }: Blob, at: Bridge): void {
  const { top, bot, yc, wall } = box;
  const xa = box.xr + at.dx - TAPER;
  const xm = xa + (wall - xa) * PINCH;
  const n = at.n;
  const H = box.hh + at.flare;
  const up = (wx: number) =>
    `L${f(xa)} ${f(top)}C${f(xa + 0.5523 * (xm - xa))} ${f(top)} ${f(xm - 0.5 * (xm - xa))} ${f(yc - n)} ${f(xm)} ${f(yc - n)}` +
    `C${f(xm + 0.55 * (wall - xm))} ${f(yc - n)} ${f(wx)} ${f(yc - n - 0.45 * (H - n))} ${f(wx)} ${f(yc - H)}`;
  const down = (wx: number) =>
    `C${f(wx)} ${f(yc + n + 0.45 * (H - n))} ${f(xm + 0.55 * (wall - xm))} ${f(yc + n)} ${f(xm)} ${f(yc + n)}` +
    `C${f(xm - 0.5 * (xm - xa))} ${f(yc + n)} ${f(xa + 0.5523 * (xm - xa))} ${f(bot)} ${f(xa)} ${f(bot)}`;
  const over = wall + box.line / 2 + 0.7;
  const start = startOf(box, at.dx);
  const end = leftEnd(box, at.dx);
  paths.fill.setAttribute('d', `${start}${up(over)}L${f(over)} ${f(yc + H)}${down(over)}${end}Z`);
  paths.edge.setAttribute('d', `${start}${up(wall)}M${f(wall)} ${f(yc + H)}${down(wall)}${end}`);
  paths.wallFill.setAttribute('d', '');
  paths.wallEdge.setAttribute('d', '');
}

// The strip with its end reaching out, and the bump on the edge of the sheet.
function paintNose({ box, paths }: Blob, at: Nose): void {
  const { top, bot, yc, wall } = box;
  const tip = box.xr + at.dx + at.L;
  const rx = at.L + lerp(CORNER, TAPER, at.s);
  const ry = lerp(CORNER, box.hh, at.s);
  const turnX = lerp(tip, tip - 0.5 * rx, at.p);
  const turnY = lerp(ry * 0.4477, ry, at.p);
  const body =
    `${startOf(box, at.dx)}L${f(tip - rx)} ${f(top)}C${f(tip - rx + 0.5523 * rx)} ${f(top)} ${f(turnX)} ${f(top + turnY)} ${f(tip)} ${f(top + ry)}` +
    `L${f(tip)} ${f(bot - ry)}C${f(turnX)} ${f(bot - turnY)} ${f(tip - rx + 0.5523 * rx)} ${f(bot)} ${f(tip - rx)} ${f(bot)}${leftEnd(box, at.dx)}Z`;
  paths.fill.setAttribute('d', body);
  paths.edge.setAttribute('d', body);

  const flat = at.B < 0.2;
  const bendX = lerp(wall - at.B, wall - 0.45 * at.B, at.p);
  const bendY = lerp(0.5 * at.bh, 0, at.p);
  const bump = (wx: number) =>
    `M${f(wx)} ${f(yc - at.bh)}C${f(wx)} ${f(yc - 0.45 * at.bh)} ${f(bendX)} ${f(yc - bendY)} ${f(wall - at.B)} ${f(yc)}` +
    `C${f(bendX)} ${f(yc + bendY)} ${f(wx)} ${f(yc + 0.45 * at.bh)} ${f(wx)} ${f(yc + at.bh)}`;
  paths.wallFill.setAttribute('d', flat ? '' : `${bump(wall + box.line / 2 + 0.7)}Z`);
  paths.wallEdge.setAttribute('d', flat ? '' : bump(wall));
}

function startOf(box: Box, dx: number): string {
  return `M${f(box.xl + dx + CORNER)} ${f(box.top)}`;
}

// From the bottom of the strip around its left end, back to where its outline starts.
function leftEnd({ xl, top, bot }: Box, dx: number): string {
  const left = xl + dx;
  return (
    `L${f(left + CORNER)} ${f(bot)}A${CORNER} ${CORNER} 0 0 1 ${f(left)} ${f(bot - CORNER)}` +
    `L${f(left)} ${f(top + CORNER)}A${CORNER} ${CORNER} 0 0 1 ${f(left + CORNER)} ${f(top)}`
  );
}

function svg<K extends keyof SVGElementTagNameMap>(name: K): SVGElementTagNameMap[K] {
  return document.createElementNS('http://www.w3.org/2000/svg', name);
}

function smooth(v: number): number {
  const x = clamp(v);
  return x * x * (3 - 2 * x);
}

function lerp(from: number, to: number, by: number): number {
  return from + (to - from) * by;
}

function clamp(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function reducedMotion(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function f(value: number): string {
  return value.toFixed(2);
}
