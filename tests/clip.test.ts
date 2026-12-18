import { describe, expect, test } from 'bun:test';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { GifReader } from 'omggif';
import { loopOf } from '../src/core/loop';
import { findBrowser } from '../src/shot/browser';
import { encodeGif } from '../src/shot/gif';
import { encodeMp4, findFfmpeg } from '../src/shot/mp4';
import { decodePng, encodePng } from '../src/shot/png';
import { runCli, tempDir } from './helpers';

const RED = [255, 0, 0, 255];
const WHITE = [255, 255, 255, 255];
const CLEAR = [0, 0, 0, 0];
const ORANGE = [244, 114, 48, 255];

describe('GIF encoding', () => {
  test('loops, keeps time at 30 fps, and decodes back to the frames', () => {
    const frames = [0, 1, 2].map((x) => strip(8, 2, x)); // a red square moving one pixel per frame
    const gif = new GifReader(encodeGif({ width: 8, height: 2, count: 3, frame: (i) => at(frames, i).slice() }, 30));
    expect(gif.loopCount()).toBe(0);
    expect([0, 1, 2].map((i) => gif.frameInfo(i).delay)).toEqual([3, 3, 4]);
    // After the first, each frame covers the box around what changed: the column the square left, the one it took.
    expect([1, 2].map((i) => [gif.frameInfo(i).x, gif.frameInfo(i).width, gif.frameInfo(i).height])).toEqual([
      [0, 3, 2],
      [1, 3, 2],
    ]);
    expect(gif.frameInfo(0).transparent_index).toBeNull();
    expect(gif.frameInfo(1).transparent_index).toBe(2); // after the two colors of the palette
    expect(playedFrames(gif)).toEqual(frames);
  });

  test('keeps what the film leaves see-through', () => {
    const frames = [0, 1].map((x) => Uint8Array.from([...CLEAR, ...strip(3, 1, x)])); // see-through, then the red one
    const gif = new GifReader(encodeGif({ width: 4, height: 1, count: 2, frame: (i) => at(frames, i).slice() }, 30));
    expect(gif.frameInfo(0).transparent_index).toBe(3); // after the three colors of the palette
    expect(playedFrames(gif)).toEqual(frames);
  });
});

describe.skipIf(!hasFfmpeg())('MP4 encoding', () => {
  test('plays the frames at their pace, in an even size, as a video the UI loops', async () => {
    const frames = [0, 2, 4].map((x) => strip(17, 9, x)); // a red square moving two pixels per frame
    const path = join(tempDir(), 'move.mp4');
    const film = { width: 17, height: 9, count: 3, frame: (i: number) => at(frames, i).slice() };
    expect(await encodeMp4(film, 10, path, findFfmpeg())).toEqual({ width: 16, height: 8 });
    const played = filmFrames(path, 16, 8);
    expect(played.map((frame) => firstRed(frame, 16, 4))).toEqual([0, 2, 4]);
    expect(loopOf(path)).toEqual({ width: 16, height: 8 });
  });

  test('keeps the colors of the page', async () => {
    const path = join(tempDir(), 'orange.mp4');
    const frame = () => Uint8Array.from({ length: 16 * 16 * 4 }, (_, i) => at(ORANGE, i % 4));
    await encodeMp4({ width: 16, height: 16, count: 2, frame }, 10, path, findFfmpeg());
    const [first] = filmFrames(path, 16, 16);
    pixel(first, 16, 8, 8).forEach((value, channel) => expect(Math.abs(value - at(ORANGE, channel))).toBeLessThan(4));
  });
});

describe('PNG encoding', () => {
  test('decodes back to the image, transparency included', () => {
    const image = {
      width: 3,
      height: 2,
      data: Uint8Array.from([...RED, ...CLEAR, ...WHITE, 9, 8, 7, 128, ...WHITE, ...RED]),
    };
    expect(decodePng(encodePng(image))).toEqual(image);
  });
});

describe('stripbay clip arguments', () => {
  test.each([
    [['clip', 'a', 'out.png'], 'stripbay clip writes an MP4 or a GIF: name it .mp4 or .gif, not "out.png"'],
    [['clip', 'a', 'b.gif', '--fps', '60'], 'Invalid --fps "60", expected a whole number from 1 to 50'],
    [['clip', 'a', 'b.mp4', '--fps', '61'], 'Invalid --fps "61", expected a whole number from 1 to 60'],
    [['clip', 'a', 'b.gif', '--clip', '1,2,3'], 'Invalid --clip "1,2,3", expected x,y,width,height in CSS pixels'],
    [['clip', 'a', 'b.gif', '--clip', '0,0,9,9', '--selector', 'p'], 'Use either --selector or --clip, not both'],
    [['clip', 'a', 'b.gif', '--dark', '--schemes', 'both'], 'Use either --dark or --schemes, not both'],
    [['clip', 'a', 'b.gif', '--schemes', 'dim'], 'Invalid --schemes "dim", expected light, dark or both'],
  ])('%p fails before starting a browser', async (args, error) => {
    const result = await runCli(tempDir(), args);
    expect(result).toMatchObject({ code: 1, stdout: '', stderr: `stripbay: ${error}\n` });
  });
});

describe.skipIf(!hasBrowser())('stripbay clip without ffmpeg', () => {
  test('refuses an MP4 before it films, and says what to do', async () => {
    await withPage('<p>Still</p>', async (url, dir) => {
      const lost = await runCli(dir, ['clip', url, 'still.mp4'], { env: { STRIPBAY_FFMPEG: join(dir, 'ffmpeg') } });
      expect(lost).toMatchObject({ code: 1, stdout: '' });
      expect(lost.stderr).toBe(`stripbay: STRIPBAY_FFMPEG points to a missing file: ${join(dir, 'ffmpeg')}\n`);
    });
  });
});

describe.skipIf(!hasBrowser() || !hasFfmpeg())('stripbay clip to MP4', () => {
  test.concurrent(
    'films the same frames as to a GIF',
    async () => {
      const page = `<style>body { margin: 0; background: #fff }
      div { width: 20px; height: 20px; background: #f00; animation: move 1s linear infinite }
      @keyframes move { to { transform: translateX(200px) } }</style><div></div>`;
      await withPage(page, async (url, dir) => {
        const args = ['--size', '300x40', '--duration', '1000', '--fps', '10', '--scale', '1', '--wait', '0'];
        const result = await runCli(dir, ['clip', url, 'move.mp4', ...args]);
        expect(result.stdout).toStartWith(`Saved ${join(dir, 'move.mp4')} (300x40, 10 frames, `);
        const lefts = filmFrames(join(dir, 'move.mp4'), 300, 40).map((frame) => firstRed(frame, 300, 10));
        expect(lefts).toEqual([0, 20, 40, 60, 80, 100, 120, 140, 160, 180]);
      });
    },
    60_000,
  );
});

describe.skipIf(!hasBrowser())('stripbay clip', () => {
  test.concurrent(
    'plays the animations frame by frame, whatever the capture speed',
    async () => {
      const page = `<style>body { margin: 0; background: #fff }
      div { width: 20px; height: 20px; background: #f00; animation: move 1s linear infinite }
      @keyframes move { to { transform: translateX(200px) } }</style><div></div>`;
      await withPage(page, async (url, dir) => {
        const args = ['--size', '300x40', '--duration', '1000', '--fps', '10', '--scale', '1', '--wait', '0'];
        const result = await runCli(dir, ['clip', url, 'move.gif', ...args]);
        expect(result.stdout).toStartWith(`Saved ${join(dir, 'move.gif')} (300x40, 10 frames, `);
        const gif = new GifReader(readFileSync(join(dir, 'move.gif')));
        const lefts = playedFrames(gif).map((frame) => firstRed(frame, gif.width, 10));
        expect(lefts).toEqual([0, 20, 40, 60, 80, 100, 120, 140, 160, 180]);
      });
    },
    60_000,
  );

  test.concurrent(
    'finishes an animation played to its end, so what the page chains after it plays too',
    async () => {
      // The second square shows up once the first one has moved, at 300ms, and is played from that frame on.
      const page = `<style>body { margin: 0; background: #fff }
      div { position: absolute; left: 0; width: 20px; height: 20px; background: #f00 }
      #second { top: 30px; display: none }</style><div></div><div id="second"></div>`;
      const before = `const move = (element, to, duration) =>
        element.animate([{ transform: 'none' }, { transform: \`translateX(\${to}px)\` }], { duration, fill: 'forwards' });
      move(document.querySelector('div'), 100, 300).finished.then(() => {
        const second = document.querySelector('#second');
        second.style.display = 'block';
        move(second, 400, 2000);
      });`;
      await withPage(page, async (url, dir) => {
        const args = ['--size', '300x60', '--duration', '1000', '--fps', '10', '--scale', '1', '--wait', '0'];
        await runCli(dir, ['clip', url, 'chain.gif', ...args, '--before', before]);
        const gif = new GifReader(readFileSync(join(dir, 'chain.gif')));
        const lefts = playedFrames(gif).map((frame) => firstRed(frame, gif.width, 40));
        expect(lefts).toEqual([-1, -1, -1, 0, 20, 40, 60, 80, 100, 120]);
      });
    },
    60_000,
  );

  test.concurrent(
    'frames an element that moves once, shorter than the clip, and still films its motion',
    async () => {
      // 20px at (10, 10), 20px further each frame until it ends at 500ms, then back where it was (no fill). The area
      // spans x 0 to 134: 110 at most, and 24px of margin.
      const page = `<style>body { margin: 0; background: #fff }
      div { position: absolute; left: 10px; top: 10px; width: 20px; height: 20px; background: #f00 }</style><div></div>`;
      const before = `document.querySelector('div')
        .animate([{ transform: 'none' }, { transform: 'translateX(100px)' }], { duration: 500 })`;
      await withPage(page, async (url, dir) => {
        const args = ['--size', '300x60', '--selector', 'div', '--duration', '1000', '--fps', '10', '--scale', '1'];
        const result = await runCli(dir, ['clip', url, 'once.gif', ...args, '--wait', '0', '--before', before]);
        expect(result.stdout).toStartWith(`Saved ${join(dir, 'once.gif')} (134x54, 10 frames, `);
        const gif = new GifReader(readFileSync(join(dir, 'once.gif')));
        const lefts = playedFrames(gif).map((frame) => firstRed(frame, gif.width, 20));
        expect(lefts).toEqual([10, 30, 50, 70, 90, 10, 10, 10, 10, 10]);
      });
    },
    60_000,
  );

  test.concurrent(
    'frames an element over its whole motion, after the before script, light and dark side by side',
    async () => {
      // 20px at (100, 50), twice as big at 1s: 40px from (90, 40), then 24px of margin, at scale 2.
      const page = `<style>body { margin: 0; background: #fff } div { display: none }
      div.shown { display: block; position: absolute; left: 100px; top: 50px; width: 20px; height: 20px;
        background: #f00; animation: grow 2s linear infinite }
      @keyframes grow { 50% { scale: 2 } }
      @media (prefers-color-scheme: dark) { body { background: #000 } }</style><div></div>`;
      await withPage(page, async (url, dir) => {
        const before = "document.querySelector('div').classList.add('shown')";
        const args = ['--size', '200x120', '--selector', 'div', '--before', before, '--duration', '2000'];
        const result = await runCli(dir, ['clip', url, 'grow.gif', ...args, '--fps', '10', '--schemes', 'both']);
        expect(result.stdout).toStartWith(`Saved ${join(dir, 'grow.gif')} (352x176, 20 frames, `);
        const [first] = playedFrames(new GifReader(readFileSync(join(dir, 'grow.gif'))));
        expect([pixel(first, 352, 4, 4), pixel(first, 352, 180, 4)]).toEqual([WHITE, [0, 0, 0, 255]]);
      });
    },
    60_000,
  );

  test.concurrent(
    'scrolls the element into view, in each scheme',
    async () => {
      // Below the fold: scrolled up to the bottom of the viewport, at (100, 100), 24px into the area.
      const page = `<style>body { margin: 0; height: 2000px; background: #fff }
      div { position: absolute; left: 100px; top: 600px; width: 20px; height: 20px; background: #f00 }
      @media (prefers-color-scheme: dark) { body { background: #000 } }</style><div></div>`;
      await withPage(page, async (url, dir) => {
        const args = [
          '--size',
          '200x120',
          '--selector',
          'div',
          '--schemes',
          'both',
          '--duration',
          '20',
          '--scale',
          '1',
        ];
        const result = await runCli(dir, ['clip', url, 'below.gif', ...args, '--wait', '0']);
        expect(result.stdout).toStartWith(`Saved ${join(dir, 'below.gif')} (136x44, 1 frame, `);
        const [first] = playedFrames(new GifReader(readFileSync(join(dir, 'below.gif'))));
        expect([pixel(first, 136, 30, 30), pixel(first, 136, 68 + 30, 30)]).toEqual([RED, RED]);
      });
    },
    30_000,
  );

  test.concurrent(
    'fails on one line when no element matches the selector',
    async () => {
      await withPage('<p>Nothing to film</p>', async (url, dir) => {
        const result = await runCli(dir, ['clip', url, 'x.gif', '--selector', '.spinner', '--wait', '0']);
        expect(result).toMatchObject({
          code: 1,
          stdout: '',
          stderr: 'stripbay: No element matches --selector .spinner\n',
        });
      });
    },
    30_000,
  );
});

describe.skipIf(!hasBrowser())('stripbay clip pops', () => {
  // The cases of DOCK-351: a row shows up in a list. clip prints its lines after the one of the GIF.
  const clickAt300 = "document.body.animate([], 300).finished.then(() => document.querySelector('button').click())";
  test.concurrent.each([
    [
      'a row that shows up in one frame',
      POP,
      [],
      /^Pop at frame 16 \(0\.53 s\), center, \d+% of the area: look at frames 15-17\.$/,
    ],
    [
      'the same in a GIF at 25 fps',
      POP,
      ['--fps', '25'],
      /^Pop at frame 13 \(0\.52 s\), center, .*: look at frames 12-14\.$/,
    ],
    ['a row that fades in, the rows below jumping', FADE_PUSH, [], /^Pop at frame 10 \(0\.33 s\), center, /],
    ['a row that grows in ease-out', SMOOTH, [], /^No pop found, measured at 60 fps\.$/],
    ['a row that slides in and stops dead', LINEAR, [], /^No pop found, measured at 60 fps\.$/],
    ['a row added by a click at 300 ms of the clip', CLICK, ['--before', clickAt300], /^Pop at frame 9 \(0\.30 s\), /],
  ])(
    'measures %s',
    async (_, page, options, line) => {
      await withPage(page, async (url, dir) => {
        const args = ['--size', '600x400', '--duration', '1200', '--scale', '1', '--wait', '0', ...options];
        const result = await runCli(dir, ['clip', url, 'list.gif', ...args]);
        expect(result.stdout.trim().split('\n').slice(1)).toEqual([expect.stringMatching(line)]);
      });
    },
    60_000,
  );
});

// width x height of white, with a red square of height x height from x.
function strip(width: number, height: number, x: number): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const column = i % width;
    rgba.set(column >= x && column < x + height ? RED : WHITE, i * 4);
  }
  return rgba;
}

// Each frame as a viewer shows it: drawn over the ones before, its transparent pixels left as they were.
function playedFrames(gif: GifReader): Uint8Array[] {
  const canvas = new Uint8Array(gif.width * gif.height * 4);
  return Array.from({ length: gif.numFrames() }, (_, index) => {
    gif.decodeAndBlitFrameRGBA(index, canvas);
    return canvas.slice();
  });
}

function firstRed(rgba: Uint8Array, width: number, y: number): number {
  for (let x = 0; x < width; x++) {
    const [red, green] = pixel(rgba, width, x, y);
    if (Number(red) > 200 && Number(green) < 60) return x;
  }
  return -1;
}

function pixel(rgba: Uint8Array | undefined, width: number, x: number, y: number): number[] {
  const offset = (y * width + x) * 4;
  return Array.from(rgba?.subarray(offset, offset + 4) ?? []);
}

function at<T>(list: T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`No item ${index}`);
  return item;
}

async function withPage(page: string, test: (url: string, dir: string) => Promise<void>): Promise<void> {
  const headers = { 'Content-Type': 'text/html' };
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response(page, { headers }) });
  try {
    await test(`127.0.0.1:${server.port}/`, realpathSync(tempDir()));
  } finally {
    await server.stop(true);
  }
}

function hasFfmpeg(): boolean {
  try {
    findFfmpeg();
    return true;
  } catch {
    return false;
  }
}

// The frames of an MP4 as a player shows them, in RGBA.
function filmFrames(path: string, width: number, height: number): Uint8Array[] {
  const raw = Bun.spawnSync([
    findFfmpeg(),
    '-v',
    'error',
    '-i',
    path,
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-',
  ]).stdout;
  const size = width * height * 4;
  return Array.from(
    { length: raw.length / size },
    (_, index) => new Uint8Array(raw.subarray(index * size, (index + 1) * size)),
  );
}

function hasBrowser(): boolean {
  try {
    findBrowser();
    return true;
  } catch {
    return false;
  }
}

const LIST = `<style>body { margin: 0; font: 15px system-ui; background: #f6f6f4 } .list { width: 520px; margin: 40px }
.row { height: 44px; margin-bottom: 8px; border-radius: 8px; background: #fff; box-shadow: 0 1px 2px #0002;
  display: flex; align-items: center; padding: 0 14px } .new { background: #e8f0ff }</style>
<div class="list"><div class="row">DOCK-1 Chart switch no longer glitches</div><div class="row">DOCK-2 Rack keeps its order</div>
<div class="row new">DOCK-3 New ticket</div><div class="row">DOCK-4 Settings card shape</div>
<div class="row">DOCK-5 No orphan words</div></div>`;

// At 500 ms, the new row and the space it takes, in one frame.
const POP = `${LIST}<style>.new { animation: appear 1ms linear 500ms both; overflow: hidden }
@keyframes appear { from { height: 0; margin-bottom: 0; opacity: 0 } to { height: 44px; margin-bottom: 8px; opacity: 1 } }</style>`;

// At 300 ms, the space of the new row opens in one frame, and the row fades in it.
const FADE_PUSH = `${LIST.replace('<div class="row new">DOCK-3 New ticket</div>', '<div class="slot"><div class="row new">DOCK-3 New ticket</div></div>')}
<style>.slot { animation: open 1ms linear 300ms both; overflow: hidden } @keyframes open { from { height: 0 } to { height: 52px } }
.slot .row { animation: fade 450ms cubic-bezier(.16,1,.3,1) 300ms both } @keyframes fade { from { opacity: 0 } }</style>`;

// From 300 ms, the new row grows and fades in, what it pushes glides.
const SMOOTH = `${LIST}<style>.new { animation: grow 450ms cubic-bezier(.16,1,.3,1) 300ms both; overflow: hidden }
@keyframes grow { from { height: 0; margin-bottom: 0; opacity: 0; transform: translateY(-8px) } }</style>`;

// From 300 ms, the new row slides in at a constant speed, and stops dead.
const LINEAR = `${LIST}<style>.new { animation: slide 500ms linear 300ms both }
@keyframes slide { from { transform: translateX(-300px) } }</style>`;

// A click on the button adds the new row, at once.
const CLICK = `${LIST.replace('<div class="row new">DOCK-3 New ticket</div>', '<button>Add</button>')}
<script>document.querySelector('button').onclick = (event) => event.target.outerHTML = '<div class="row new">DOCK-3 New ticket</div>';</script>`;
