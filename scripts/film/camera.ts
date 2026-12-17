import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { Size, Studio } from '../readme/studio';

// Films a page as the browser paints it. Chrome's screencast hands over each frame it paints, up to 60 a second, with
// the time it painted it: a capture asked for would take 50 ms at this size, too slow for a steady motion. Each frame
// lasts until the next one. For a film, ffmpeg samples that at a steady pace into an MP4 that a social network takes
// as it is: H.264, yuv420p, no sound track, its index first. A GIF of the studio (readme/studio.ts) takes PNG frames,
// with the colors as painted.

export interface Footage {
  dir: string; // where the frames are, removed once developed
  frames: Frame[];
  end: number; // when the scene was over, in seconds as the frames are timed
}

export interface Frame {
  file: string;
  at: number; // when the browser painted it, in seconds since the epoch
}

export type FrameFormat = 'jpeg' | 'png';

const ScreencastFrame = z.object({
  data: z.string(),
  sessionId: z.number(),
  metadata: z.object({ timestamp: z.number() }),
});

const FFMPEG = process.env.FFMPEG || '/opt/homebrew/bin/ffmpeg';
const FPS = 30;
const JPEG_QUALITY = 92;
// Constant quality, capped so that the film stays under 10 MB, the limit of a post, whatever moves in it.
const H264 = [
  ...['-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-maxrate', '2M', '-bufsize', '4M'],
  ...['-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an'],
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
  await cut();
  return { dir, frames, end: Date.now() / 1000 };
}

// The MP4 of the footage, at a steady 30 fps. Returns its length in seconds.
export async function develop(footage: Footage, out: string): Promise<number> {
  const list = join(footage.dir, 'frames.txt');
  writeFileSync(list, concatList(footage));
  mkdirSync(dirname(out), { recursive: true });
  await ffmpeg([
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    list,
    '-vf',
    `fps=${FPS},scale=in_range=pc:out_range=tv,format=yuv420p`,
    ...H264,
    out,
  ]);
  discard(footage);
  const first = footage.frames[0];
  return first ? footage.end - first.at : 0;
}

// The frame on screen at each tick of a steady pace, from the first one painted to the end of the scene.
export function atPace({ frames, end }: Footage, fps: number): Frame[] {
  const first = frames[0];
  if (!first) throw new Error('Nothing was filmed');
  const count = Math.max(1, Math.round((end - first.at) * fps));
  return Array.from(
    { length: count },
    (_, tick) => frames.findLast((frame) => frame.at <= first.at + tick / fps) ?? first,
  );
}

export function discard(footage: Footage): void {
  rmSync(footage.dir, { recursive: true, force: true });
}

// Each frame for as long as it was on screen. The concat demuxer drops the duration of the last file: it comes twice.
function concatList({ frames, end }: Footage): string {
  const last = frames.at(-1);
  if (!last) throw new Error('Nothing was filmed');
  const lines = frames.flatMap((frame, index) => {
    const next = frames[index + 1]?.at ?? end;
    return [`file '${frame.file}'`, `duration ${(next - frame.at).toFixed(4)}`];
  });
  return [...lines, `file '${last.file}'`, ''].join('\n');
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
