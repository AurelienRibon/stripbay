import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { StripbayError } from '../core/errors';
import { findBrowser } from './browser';
import { openHeadlessPage, type HeadlessPage } from './page';

export interface ShotOptions {
  url: string;
  out: string; // absolute path of the PNG to write
  width: number;
  height: number;
  full: boolean; // the whole page height instead of the viewport
  dark: boolean; // prefers-color-scheme: dark
  waitMs: number; // after the load event, for the page to fetch its data and settle
}

export interface Shot {
  path: string;
  width: number;
  height: number;
}

const TIMEOUT_MS = 20_000;

// Hard timeout: a browser that hangs is killed and the shot fails with one line.
export async function takeShot(options: ShotOptions): Promise<Shot> {
  const binary = findBrowser();
  const page = await openHeadlessPage(binary, options);
  let timer: Timer | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timedOut(binary, options.waitMs)), TIMEOUT_MS + options.waitMs);
  });
  try {
    const png = await Promise.race([capture(page, options), timeout]);
    mkdirSync(dirname(options.out), { recursive: true });
    writeFileSync(options.out, png);
    return { path: options.out, ...pngSize(png) };
  } finally {
    clearTimeout(timer);
    await page.close();
  }
}

async function capture(page: HeadlessPage, options: ShotOptions): Promise<Buffer> {
  await page.send('Page.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: options.width,
    height: options.height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const scheme = options.dark ? 'dark' : 'light';
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  const loaded = page.nextEvent('Page.loadEventFired');
  const { errorText } = await page.send('Page.navigate', { url: options.url });
  if (errorText) throw new StripbayError('invalid', `Cannot load ${options.url}: ${errorText}`);
  await loaded;
  await Bun.sleep(options.waitMs);
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', ...(await fullPageClip(page, options)) });
  return Buffer.from(data, 'base64');
}

async function fullPageClip(page: HeadlessPage, options: ShotOptions): Promise<object> {
  if (!options.full) return {};
  const { cssContentSize } = await page.send('Page.getLayoutMetrics');
  const height = Math.max(options.height, Math.ceil(cssContentSize.height));
  return { captureBeyondViewport: true, clip: { x: 0, y: 0, width: options.width, height, scale: 1 } };
}

// Width and height from the PNG header (IHDR chunk).
function pngSize(png: Buffer): { width: number; height: number } {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

function timedOut(binary: string, waitMs: number): StripbayError {
  const seconds = Math.round((TIMEOUT_MS + waitMs) / 1000);
  return new StripbayError('conflict', `Screenshot timed out after ${seconds}s, browser killed (${binary})`);
}
