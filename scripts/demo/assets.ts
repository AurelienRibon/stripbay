import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { NO_APP_COPY } from '../../src/shot/browser';
import { STRIP } from './island-mockups';
import { DOCUMENTS, MOCKUPS } from './mockups';

// Files attached by the demo tickets: app screenshots rendered by headless Chrome from HTML mockups,
// a short video and gifs made with ffmpeg, standalone HTML pages, a CSV and a text file.

export type AssetName =
  keyof typeof MOCKUPS | keyof typeof DOCUMENTS | 'chart-fix.mp4' | 'chart-fix.gif' | 'island-bounce.gif';

const FFMPEG = process.env.FFMPEG || '/opt/homebrew/bin/ffmpeg';

export async function makeAssets(dir: string): Promise<(name: AssetName) => string> {
  mkdirSync(dir, { recursive: true });
  const chrome = findChrome();
  for (const [name, mockup] of Object.entries(MOCKUPS)) {
    const html = join(dir, `${name}.html`);
    writeFileSync(html, mockup.html);
    await screenshot(chrome, html, join(dir, name), mockup.size);
  }
  await run([FFMPEG, '-y', '-loglevel', 'error', ...videoArgs(dir), join(dir, 'chart-fix.mp4')]);
  await run([FFMPEG, '-y', '-loglevel', 'error', ...gifArgs(dir), join(dir, 'chart-fix.gif')]);
  await run([FFMPEG, '-y', '-loglevel', 'error', ...islandGifArgs(dir), join(dir, 'island-bounce.gif')]);
  for (const [name, text] of Object.entries(DOCUMENTS)) writeFileSync(join(dir, name), text);
  return (name) => join(dir, name);
}

// Before and after frames of the chart fix, cross-faded: a 4 second "screen recording".
function videoArgs(dir: string): string[] {
  return [
    ...['-loop', '1', '-t', '2.2', '-i', join(dir, 'storm-chart-before.png')],
    ...['-loop', '1', '-t', '2.2', '-i', join(dir, 'storm-chart-after.png')],
    '-filter_complex',
    '[0][1]xfade=transition=slideleft:duration=0.5:offset=1.7,scale=390:-2,format=yuv420p',
    ...['-c:v', 'libx264', '-movflags', '+faststart', '-r', '30'],
  ];
}

function gifArgs(dir: string): string[] {
  return [
    ...['-loop', '1', '-t', '1.5', '-i', join(dir, 'storm-chart-before.png')],
    ...['-loop', '1', '-t', '1.5', '-i', join(dir, 'storm-chart-after.png')],
    '-filter_complex',
    '[0][1]xfade=transition=fade:duration=0.4:offset=1.1,scale=240:-1,fps=12,split[a][b];[a]palettegen[p];[b][p]paletteuse',
  ];
}

// The island's strip of frames played one after the other, the last one held a second before it loops.
function islandGifArgs(dir: string): string[] {
  const { width, height, frames, frameMs } = STRIP;
  const fps = 1000 / frameMs;
  return [
    ...[
      '-loop',
      '1',
      '-framerate',
      String(fps),
      '-t',
      String((frames * frameMs) / 1000 + 1),
      '-i',
      join(dir, 'island-strip.png'),
    ],
    '-filter_complex',
    `crop=${width}:${height}:0:'min(n\,${frames - 1})*${height}',split[a][b];[a]palettegen[p];[b][p]paletteuse`,
  ];
}

async function screenshot(chrome: string, html: string, out: string, size: string): Promise<void> {
  await run([
    chrome,
    '--headless',
    '--disable-gpu',
    '--hide-scrollbars',
    NO_APP_COPY,
    '--force-device-scale-factor=1',
    `--window-size=${size}`,
    `--screenshot=${out}`,
    `file://${html}`,
  ]);
}

async function run(command: string[]): Promise<void> {
  const child = Bun.spawn(command, { stdout: 'ignore', stderr: 'pipe' });
  const timer = setTimeout(() => child.kill(), 30_000);
  const code = await child.exited;
  clearTimeout(timer);
  if (code !== 0) throw new Error(`${command[0]} failed: ${await new Response(child.stderr).text()}`);
}

// Chrome's --screenshot needs a build that exits after the shot: Playwright's headless shell does,
// Google Chrome does with --headless. $CHROME wins.
function findChrome(): string {
  const playwright = join(homedir(), 'Library/Caches/ms-playwright');
  const shells = existsSync(playwright)
    ? readdirSync(playwright)
        .filter((name) => name.startsWith('chromium_headless_shell-'))
        .map((name) => join(playwright, name, 'chrome-headless-shell-mac-arm64/chrome-headless-shell'))
    : [];
  const candidates = [
    process.env.CHROME,
    ...shells,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter((path): path is string => Boolean(path));
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error('No Chrome found to render the demo screenshots: set $CHROME');
  return found;
}
