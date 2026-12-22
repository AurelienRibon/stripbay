import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { Rect, Size, Studio } from '../readme/studio';
import { stopClock } from './clock';

// Films a page as the browser paints it. Chrome's screencast hands over each frame it paints, up to 60 a second, with
// the time it painted it: a capture asked for would take 50 ms at this size, too slow for a steady motion. Each frame
// lasts until the next one, and ffmpeg samples that at a steady pace into an MP4 that a social network or a page takes
// as it is: H.264, yuv420p, no sound track, its index first. A film of the site (readme/studio.ts) keeps a part of the
// window, from PNG frames, and has a poster: its first frame as a PNG, which a page shows until the film plays.
//
// Or it renders the film frame by frame, on the clock of the page (clock.ts): a capture per frame, each one taken
// once the page is at the time of its frame. As steady as the page itself, however slow the capture.

export interface Footage {
  dir: string; // where the frames are, removed once developed
  frames: Frame[];
  end: number; // when the scene was over, in seconds as the frames are timed
}

interface Frame {
  file: string;
  at: number; // when the browser painted it, in seconds since the epoch
}

export type FrameFormat = 'jpeg' | 'png';

// How the footage is developed: at what pace, the part of the window kept, the poster to write beside the film, and a
// cap on its bitrate for a film that must stay under a size whatever moves in it.
export interface Print {
  fps: number;
  frame: Rect | null; // in device pixels, null for the whole window
  poster: string | null;
  maxMbps: number | null;
}

const ScreencastFrame = z.object({
  data: z.string(),
  sessionId: z.number(),
  metadata: z.object({ timestamp: z.number() }),
});

export const FFMPEG = process.env.FFMPEG || '/opt/homebrew/bin/ffmpeg';
const POST: Print = { fps: 30, frame: null, poster: null, maxMbps: 2 }; // under 10 MB, the limit of a post
const JPEG_QUALITY = 92;
// Constant quality: text stays sharp in a frame viewed at full size, even as it scrolls. A key frame only where the
// picture changes: a film that loops never seeks. Four frames of reference at most: the 16 of the preset ask, at the
// size of the hero of the site, for a level of H.264 that the decoder of a Mac turns down, and the film freezes.
const H264 = [
  ...['-c:v', 'libx264', '-preset', 'veryslow', '-crf', '20', '-g', '1500', '-refs', '4'],
  ...['-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an'],
];
// The colors as painted, sRGB, and said so: Safari plays a film tagged BT.709, or not tagged, lighter than its
// poster. ffmpeg writes the tags of the frames, which setparams gives.
export const SRGB = [
  'scale=in_range=pc:out_range=tv:out_color_matrix=bt709',
  'format=yuv420p',
  'setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=iec61966-2-1',
];

// Plays the scene while the browser films the page of the studio. Its size is set again first: once a page is loaded,
// the screencast would film the whole window, under the view as well. The screencast may open on a frame of the
// window as it was, squeezed into the new size: a frame of another size than the film is left out.
export async function shoot(studio: Studio, format: FrameFormat, scene: () => Promise<void>): Promise<Footage> {
  const { page, view, scale } = studio;
  await page.send('Emulation.setDeviceMetricsOverride', { ...view, deviceScaleFactor: scale, mobile: false });
  const size = { width: view.width * scale, height: view.height * scale };
  const dir = mkdtempSync(join(tmpdir(), 'stripbay-film-'));
  const frames: Frame[] = [];
  const writes: Promise<number>[] = [];
  const stop = page.listen('Page.screencastFrame', (params) => {
    const { data, sessionId, metadata } = ScreencastFrame.parse(params);
    page.send('Page.screencastFrameAck', { sessionId }).catch(() => {}); // a last frame may land as it stops
    const image = Buffer.from(data, 'base64');
    if (!isOfSize(image, format, size)) return;
    const file = join(dir, `${String(frames.length).padStart(6, '0')}.${format}`);
    frames.push({ file, at: metadata.timestamp });
    writes.push(Bun.write(file, image));
  });
  const cut = async () => {
    await page.send('Page.stopScreencast');
    stop();
    await Promise.all(writes);
  };
  await page.send('Page.startScreencast', { format, quality: JPEG_QUALITY, everyNthFrame: 1 });
  try {
    await scene();
  } catch (error) {
    await cut();
    rmSync(dir, { recursive: true, force: true }); // nothing to develop
    throw error;
  }
  const end = Date.now() / 1000; // before the frames still on their way are written
  await cut();
  return { dir, frames, end };
}

// Plays the scene on the clock of the page, stopped, and captures each frame of it, the first one before the scene:
// footage timed by the film, at `fps`.
export async function render(studio: Studio, fps: number, scene: () => Promise<void>): Promise<Footage> {
  const dir = mkdtempSync(join(tmpdir(), 'stripbay-film-'));
  const frames: Frame[] = [];
  const capture = async (index: number) => {
    const { data } = await studio.page.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    const file = join(dir, `${String(index).padStart(6, '0')}.png`);
    await Bun.write(file, Buffer.from(data, 'base64'));
    frames.push({ file, at: index / fps });
  };
  const clock = await stopClock(studio, fps);
  studio.clock = clock;
  await capture(0);
  clock.onFrame = capture;
  try {
    await scene();
  } catch (error) {
    rmSync(dir, { recursive: true, force: true }); // nothing to develop
    throw error;
  }
  return { dir, frames, end: clock.now() / 1000 };
}

// The MP4 of the footage, at a steady pace, and its poster when the print names one. Returns its length in seconds.
export async function develop(footage: Footage, out: string, print: Print = POST): Promise<number> {
  const crop = print.frame ? [cropOf(print.frame)] : [];
  const steady = [`fps=${print.fps}`, ...SRGB];
  const cap = print.maxMbps ? ['-maxrate', `${print.maxMbps}M`, '-bufsize', `${2 * print.maxMbps}M`] : [];
  const seconds = loopable(footage.end - firstFrame(footage).at, print.fps); // not a frame more than the scene
  try {
    mkdirSync(dirname(out), { recursive: true });
    if (print.poster) await ffmpeg(['-i', firstFrame(footage).file, ...filters(crop), '-frames:v', '1', print.poster]);
    const list = join(footage.dir, 'frames.txt');
    writeFileSync(list, concatList(footage));
    const frames = ['-f', 'concat', '-safe', '0', '-i', list];
    await ffmpeg([...frames, ...filters([...crop, ...steady]), ...H264, ...cap, '-t', seconds.toFixed(3), out]);
  } finally {
    discard(footage);
  }
  return seconds;
}

// The footage cut at that length from its first frame, measured on the clock of the frames: a film that loops ends with
// what pulses in it as it was on its first frame.
export function cutAt(footage: Footage, seconds: number): Footage {
  const end = firstFrame(footage).at + seconds;
  if (end > footage.end) throw new Error(`The scene was over before ${seconds} s`);
  return { ...footage, frames: footage.frames.filter((frame) => frame.at < end), end };
}

// WebKit (Safari, Stripbay.app) does not start a looping film again when it lasts a whole number of tenths of a
// second: back on its first frame, it stays there. Such a film loses its last frame, a step of the loop nobody sees.
function loopable(seconds: number, fps: number): number {
  const tenths = seconds * 10;
  return Math.abs(tenths - Math.round(tenths)) < 1e-6 ? seconds - 1 / fps : seconds;
}

function discard(footage: Footage): void {
  rmSync(footage.dir, { recursive: true, force: true });
}

// Each frame for as long as it was on screen. ffmpeg reads an image as a film of its own, at 25 frames a second: it
// would round the time of each frame to 40 ms, and keep 25 of them a second at most. To the millisecond, rather. The
// concat demuxer drops the duration of the last file: it comes twice.
function concatList({ frames, end }: Footage): string {
  const last = frames.at(-1);
  if (!last) throw new Error('Nothing was filmed');
  const fileOf = (frame: Frame) => [`file '${frame.file}'`, 'option framerate 1000'];
  const lines = frames.flatMap((frame, index) => {
    const next = frames[index + 1]?.at ?? end;
    return [...fileOf(frame), `duration ${(next - frame.at).toFixed(6)}`];
  });
  return [...lines, ...fileOf(last), ''].join('\n');
}

function firstFrame({ frames }: Footage): Frame {
  const first = frames[0];
  if (!first) throw new Error('Nothing was filmed');
  return first;
}

function cropOf({ x, y, width, height }: Rect): string {
  return `crop=${width}:${height}:${x}:${y}`;
}

function filters(chain: string[]): string[] {
  return chain.length ? ['-vf', chain.join(',')] : [];
}

async function ffmpeg(args: string[]): Promise<void> {
  const child = Bun.spawn([FFMPEG, '-y', '-loglevel', 'error', ...args], { stdout: 'ignore', stderr: 'pipe' });
  if ((await child.exited) !== 0) throw new Error(`ffmpeg failed: ${await new Response(child.stderr).text()}`);
}

function isOfSize(image: Buffer, format: FrameFormat, size: Size): boolean {
  const { width, height } = sizeOf(image, format);
  return width === size.width && height === size.height;
}

// The size an image says it has: in the header of a PNG, in the frame segment of a JPEG (SOF0 to SOF2), which
// comes after segments that each start with their length.
function sizeOf(image: Buffer, format: FrameFormat): Size {
  if (format === 'png') return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
  for (let at = 2; at + 9 <= image.length; at += 2 + image.readUInt16BE(at + 2)) {
    const marker = image.readUInt8(at + 1);
    if (marker >= 0xc0 && marker <= 0xc2)
      return { width: image.readUInt16BE(at + 7), height: image.readUInt16BE(at + 5) };
  }
  throw new Error('A frame of the screencast is a JPEG with no size');
}
