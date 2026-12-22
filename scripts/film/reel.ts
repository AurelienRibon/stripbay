import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Size, Studio } from '../readme/studio';
import { FFMPEG, SRGB } from './camera';
import { stopClock } from './clock';

// Renders a launch film frame by frame on the clock of the page, each frame handed to ffmpeg as it is captured: a
// minute of film at this size would fill the disk. The MP4 is made for X, which compresses it again: H.264 High, at a
// quality well over what it keeps.

export interface Reel {
  fps: number; // of the clock of the film: the gestures move at this pace
  every: number; // a frame kept out of that many: 1 for all, 2 for a draft at half the pace
  size: Size; // of the film, whatever the size of the captures
  out: string;
  beforeFrame(): Promise<void>; // once the page is at the time of the frame
}

const H264 = [
  ...['-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', '14', '-refs', '4'],
  ...['-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an'],
];

// Returns the length of the film in seconds.
export async function roll(studio: Studio, reel: Reel, scene: () => Promise<void>): Promise<number> {
  const { fps, every, size, out } = reel;
  mkdirSync(dirname(out), { recursive: true });
  const frames = ['-f', 'image2pipe', '-c:v', 'png', '-framerate', String(fps / every), '-i', '-'];
  const scaled = `scale=${size.width}:${size.height}:flags=lanczos`;
  const encode = ['-vf', [scaled, ...SRGB].join(','), ...H264, out];
  const ffmpeg = Bun.spawn([FFMPEG, '-y', '-loglevel', 'error', ...frames, ...encode], {
    stdin: 'pipe',
    stdout: 'ignore',
    stderr: 'pipe',
  });
  const capture = async (index: number) => {
    await reel.beforeFrame();
    if (index % every) return;
    const { data } = await studio.page.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    ffmpeg.stdin.write(Buffer.from(data, 'base64'));
    await ffmpeg.stdin.flush();
  };
  const clock = await stopClock(studio, fps);
  studio.clock = clock;
  await capture(0);
  clock.onFrame = capture;
  try {
    await scene();
  } finally {
    await ffmpeg.stdin.end();
  }
  if ((await ffmpeg.exited) !== 0) throw new Error(`ffmpeg failed: ${await new Response(ffmpeg.stderr).text()}`);
  return clock.now() / 1000;
}
