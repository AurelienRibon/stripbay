import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { MOCKUPS, REPORT_HTML, EXPORT_CSV } from './mockups';

// Files attached by the demo tickets: app screenshots rendered by headless Chrome from HTML mockups,
// a short video and a gif made with ffmpeg, a standalone HTML report and a CSV.

export type AssetName = keyof typeof MOCKUPS | 'chart-fix.mp4' | 'chart-fix.gif' | 'anomaly-report.html' | 'export.csv';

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
  writeFileSync(join(dir, 'anomaly-report.html'), REPORT_HTML);
  writeFileSync(join(dir, 'export.csv'), EXPORT_CSV);
  return (name) => join(dir, name);
}

// Before and after frames of the chart fix, cross-faded: a 4 second "screen recording".
function videoArgs(dir: string): string[] {
  return [
    ...['-loop', '1', '-t', '2.2', '-i', join(dir, 'stoic-chart-before.png')],
    ...['-loop', '1', '-t', '2.2', '-i', join(dir, 'stoic-chart-after.png')],
    '-filter_complex',
    '[0][1]xfade=transition=slideleft:duration=0.5:offset=1.7,scale=390:-2,format=yuv420p',
    ...['-c:v', 'libx264', '-movflags', '+faststart', '-r', '30'],
  ];
}

function gifArgs(dir: string): string[] {
  return [
    ...['-loop', '1', '-t', '1.5', '-i', join(dir, 'stoic-chart-before.png')],
    ...['-loop', '1', '-t', '1.5', '-i', join(dir, 'stoic-chart-after.png')],
    '-filter_complex',
    '[0][1]xfade=transition=fade:duration=0.4:offset=1.1,scale=240:-1,fps=12,split[a][b];[a]palettegen[p];[b][p]paletteuse',
  ];
}

async function screenshot(chrome: string, html: string, out: string, size: string): Promise<void> {
  await run([
    chrome,
    '--headless',
    '--disable-gpu',
    '--hide-scrollbars',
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
