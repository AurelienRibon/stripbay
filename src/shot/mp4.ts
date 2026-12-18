import { existsSync } from 'node:fs';
import { StripbayError } from '../core/errors';
import type { Film } from './gif';

// An MP4 that plays in a loop where it is shown, encoded by ffmpeg in H.264: WebKit decodes it off the thread that
// runs the page, where a GIF is decoded on it, frame after frame.

const INSTALL = 'brew install ffmpeg';
const USUAL_PLACES = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']; // Homebrew, when PATH does not have them

// H.264 in 4:2:0 takes even sizes: an odd one loses its last line of pixels, which no scaling blurs.
const EVEN = 'crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0';
// The colors of the page: BT.709 values, said to follow the sRGB curve. Said to follow the BT.709 one, WebKit shows
// them paler.
const COLORS = [
  'scale=out_color_matrix=bt709:out_range=tv',
  'setparams=color_primaries=bt709:color_trc=iec61966-2-1:colorspace=bt709:range=tv',
];
// Visually lossless on the text of a page, at a tenth of the bytes of the GIF.
const QUALITY = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p'];

// First match wins: $STRIPBAY_FFMPEG, the one in PATH, then where Homebrew puts it.
export function findFfmpeg(): string {
  const override = process.env.STRIPBAY_FFMPEG;
  if (override) {
    if (existsSync(override)) return override;
    throw new StripbayError('invalid', `STRIPBAY_FFMPEG points to a missing file: ${override}`);
  }
  const found = Bun.which('ffmpeg') ?? USUAL_PLACES.find((path) => existsSync(path));
  if (found) return found;
  throw new StripbayError(
    'not_found',
    `No ffmpeg found: stripbay clip encodes its MP4 with it. Run "${INSTALL}", set STRIPBAY_FFMPEG, or name the file .gif`,
  );
}

// Writes the film at `out`, played at fps, and returns its size: the one of the film, made even.
export async function encodeMp4(film: Film, fps: number, out: string, ffmpeg: string): Promise<Size> {
  const input = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${film.width}x${film.height}`, '-r', String(fps)];
  const filters = ['-vf', [EVEN, ...COLORS].join(',')];
  const output = [...filters, ...QUALITY, '-movflags', '+faststart', '-an', out];
  const child = Bun.spawn([ffmpeg, '-y', '-v', 'error', ...input, '-i', '-', ...output], {
    stdin: 'pipe',
    stdout: 'ignore',
    stderr: 'pipe',
  });
  const fed = feed(child.stdin, film);
  const [code, errors] = await Promise.all([child.exited, new Response(child.stderr).text(), fed]);
  if (code !== 0) throw new StripbayError('invalid', `ffmpeg could not encode the clip: ${lastLine(errors)}`);
  return { width: even(film.width), height: even(film.height) };
}

interface Size {
  width: number;
  height: number;
}

// A frame at a time, each one written before the next is decoded: a whole film does not fit in memory. When
// ffmpeg stops reading (it failed), its exit code and its words tell why, not the pipe.
async function feed(stdin: Bun.FileSink, film: Film): Promise<void> {
  try {
    for (let index = 0; index < film.count; index++) {
      stdin.write(film.frame(index));
      await stdin.flush();
    }
    await stdin.end();
  } catch {
    // closed by ffmpeg
  }
}

function even(size: number): number {
  return size - (size % 2);
}

function lastLine(text: string): string {
  return text.trim().split('\n').at(-1) || 'no output';
}
