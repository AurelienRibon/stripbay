import { extname, resolve } from 'node:path';
import { StripbayError } from '../core/errors';
import { takeClip, type Area, type ClipFormat, type Pop, type Rect, type Scheme } from '../shot/clip';
import { MOTION_FPS, type Box } from '../shot/motion';
import { arg, expectPositionals, parseCommand } from './args';
import { DEFAULT_WAIT_MS, parseSize, parseWait, toUrl } from './shot';

const DEFAULT_DURATION_MS = 2000;
const MAX_DURATION_MS = 20_000; // past it, a GIF is too heavy to attach
const DEFAULT_FPS = 50; // slower, the first frame of a fast transition holds most of its motion, and looks like a pop
const MAX_FPS = 50; // GIF delays are in hundredths of a second, and browsers slow down the shorter ones
const DEFAULT_SCALE = 2; // crisp on a Retina screen
const MAX_SCALE = 3;
const FORMATS: ReadonlyMap<string, ClipFormat> = new Map([
  ['.mp4', 'mp4'],
  ['.gif', 'gif'],
]);

// stripbay clip <url> <out.mp4|out.gif> [--size WxH] [--selector <css> | --clip x,y,w,h] [--duration <ms>] [--fps <n>]
//               [--scale <n>] [--dark | --schemes light|dark|both] [--before <js>] [--wait <ms>]
export async function clip(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, {
    size: { type: 'string', default: '1440x900' },
    selector: { type: 'string' },
    clip: { type: 'string' },
    duration: { type: 'string' },
    fps: { type: 'string' },
    scale: { type: 'string' },
    dark: { type: 'boolean', default: false },
    schemes: { type: 'string' },
    before: { type: 'string' },
    wait: { type: 'string' },
  });
  expectPositionals('clip', positionals, 2, 2);
  const result = await takeClip({
    url: toUrl(arg(positionals, 0)),
    ...parseOut(arg(positionals, 1)),
    ...parseSize(values.size),
    scale: parseCount('--scale', values.scale, DEFAULT_SCALE, MAX_SCALE),
    area: parseArea(values.selector, values.clip),
    durationMs: parseCount('--duration', values.duration, DEFAULT_DURATION_MS, MAX_DURATION_MS),
    fps: parseCount('--fps', values.fps, DEFAULT_FPS, MAX_FPS),
    schemes: parseSchemes(values.dark, values.schemes),
    before: values.before,
    waitMs: values.wait === undefined ? DEFAULT_WAIT_MS : parseWait(values.wait),
  });
  const frames = `${result.frames} frame${result.frames === 1 ? '' : 's'}`;
  const size = `${result.width}x${result.height}, ${frames}, ${Math.ceil(result.bytes / 1024)} KB`;
  return [`Saved ${result.path} (${size})`, ...popLines(result.pops)].join('\n');
}

// One line per pop with the frames to look at, one line when there is none, nothing for a clip too short to tell.
function popLines(pops: Pop[] | null): string[] {
  if (!pops) return [];
  if (pops.length === 0) return [`No pop found, measured at ${MOTION_FPS} fps.`];
  return pops.map((pop) => {
    const at = `frame ${pop.frame} (${(pop.timeMs / 1000).toFixed(2)} s)`;
    const area = `${Math.round(pop.share * 100)}% of the area`;
    return `Pop at ${at}, ${placeOf(pop.box)}, ${area}: look at frames ${pop.from}-${pop.to}.`;
  });
}

// Where the box sits, by thirds of the area: "top left", "right", "center"...
function placeOf(box: Box): string {
  const third = (start: number, end: number) => Math.min(2, Math.floor(((start + end) / 2) * 3));
  const row = ['top', '', 'bottom'][third(box.top, box.bottom)];
  const column = ['left', '', 'right'][third(box.left, box.right)];
  return [row, column].filter(Boolean).join(' ') || 'center';
}

// The extension names the format: an MP4 by default, a GIF where only an image shows.
function parseOut(out: string): { out: string; format: ClipFormat } {
  const format = FORMATS.get(extname(out).toLowerCase());
  if (!format)
    throw new StripbayError('invalid', `stripbay clip writes an MP4 or a GIF: name it .mp4 or .gif, not "${out}"`);
  return { out: resolve(out), format };
}

function parseCount(option: string, value: string | undefined, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1 || count > max) {
    throw new StripbayError('invalid', `Invalid ${option} "${value}", expected a whole number from 1 to ${max}`);
  }
  return count;
}

function parseArea(selector: string | undefined, clip: string | undefined): Area {
  if (selector !== undefined && clip !== undefined) {
    throw new StripbayError('invalid', 'Use either --selector or --clip, not both');
  }
  if (selector !== undefined) return { selector };
  return clip === undefined ? null : { rect: parseRect(clip) };
}

function parseRect(clip: string): Rect {
  const [x, y, width, height] = (/^(\d+),(\d+),(\d+),(\d+)$/.exec(clip)?.slice(1) ?? []).map(Number);
  if (x === undefined || y === undefined || !width || !height) {
    throw new StripbayError('invalid', `Invalid --clip "${clip}", expected x,y,width,height in CSS pixels`);
  }
  return { x, y, width, height };
}

function parseSchemes(dark: boolean, schemes: string | undefined): Scheme[] {
  if (schemes === undefined) return [dark ? 'dark' : 'light'];
  if (dark) throw new StripbayError('invalid', 'Use either --dark or --schemes, not both');
  if (schemes === 'both') return ['light', 'dark'];
  if (schemes === 'light' || schemes === 'dark') return [schemes];
  throw new StripbayError('invalid', `Invalid --schemes "${schemes}", expected light, dark or both`);
}
