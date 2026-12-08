import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { withHeadlessPage, loadPage, type HeadlessPage } from './page';
import { pngSize } from './png';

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

export async function takeShot(options: ShotOptions): Promise<Shot> {
  const task = { label: 'Screenshot', budgetMs: TIMEOUT_MS + options.waitMs };
  const png = await withHeadlessPage(options, task, (page) => capture(page, options));
  mkdirSync(dirname(options.out), { recursive: true });
  writeFileSync(options.out, png);
  return { path: options.out, ...pngSize(png) };
}

async function capture(page: HeadlessPage, options: ShotOptions): Promise<Buffer> {
  await loadPage(page, { ...options, scale: 1 });
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', ...(await fullPageClip(page, options)) });
  return Buffer.from(data, 'base64');
}

async function fullPageClip(page: HeadlessPage, options: ShotOptions): Promise<object> {
  if (!options.full) return {};
  const { cssContentSize } = await page.send('Page.getLayoutMetrics');
  const height = Math.max(options.height, Math.ceil(cssContentSize.height));
  return { captureBeyondViewport: true, clip: { x: 0, y: 0, width: options.width, height, scale: 1 } };
}
