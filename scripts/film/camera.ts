import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { Studio } from '../readme/studio';

// Films a page as the browser paints it. Chrome's screencast hands over each frame it paints, up to 60 a second, with
// the time it painted it: a capture asked for would take 50 ms at this size, too slow for a steady motion. Each frame
// lasts until the next one, and ffmpeg samples that at a steady pace into an MP4 that a social network takes as it
// is: H.264, yuv420p, no sound track, its index first.

export interface Footage {
  dir: string; // where the frames are, removed once developed
  frames: Frame[];
  end: number; // when the scene was over, in seconds as the frames are timed
}

interface Frame {
  file: string;
  at: number; // when the browser painted it, in seconds since the epoch
}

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
// the screencast would film the whole window, under the view as well.
export async function shoot(studio: Studio, scene: () => Promise<void>): Promise<Footage> {
  const { page, view, scale } = studio;
  await page.send('Emulation.setDeviceMetricsOverride', { ...view, deviceScaleFactor: scale, mobile: false });
  const dir = mkdtempSync(join(tmpdir(), 'stripbay-film-'));
  const frames: Frame[] = [];
  const writes: Promise<number>[] = [];
  const stop = page.listen('Page.screencastFrame', (params) => {
    const { data, sessionId, metadata } = ScreencastFrame.parse(params);
    const file = join(dir, `${String(frames.length).padStart(6, '0')}.jpg`);
    frames.push({ file, at: metadata.timestamp });
    writes.push(Bun.write(file, Buffer.from(data, 'base64')));
    page.send('Page.screencastFrameAck', { sessionId }).catch(() => {}); // a last frame may land as it stops
  });
  const cut = async () => {
    await page.send('Page.stopScreencast');
    stop();
    await Promise.all(writes);
  };
  await page.send('Page.startScreencast', { format: 'jpeg', quality: JPEG_QUALITY, everyNthFrame: 1 });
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
  rmSync(footage.dir, { recursive: true, force: true });
  const first = footage.frames[0];
  return first ? footage.end - first.at : 0;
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
