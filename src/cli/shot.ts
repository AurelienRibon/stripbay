import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { StripbayError } from '../core/errors';
import { takeShot } from '../shot/capture';
import { arg, expectPositionals, parseCommand } from './args';

export const DEFAULT_WAIT_MS = 1000;

// stripbay shot <url> <out.png> [--size WxH] [--full] [--dark] [--wait <ms>]
export async function shot(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, {
    size: { type: 'string', default: '1440x900' },
    full: { type: 'boolean', default: false },
    dark: { type: 'boolean', default: false },
    wait: { type: 'string' },
  });
  expectPositionals('shot', positionals, 2, 2);
  const result = await takeShot({
    url: toUrl(arg(positionals, 0)),
    out: resolve(arg(positionals, 1)),
    ...parseSize(values.size),
    full: values.full,
    dark: values.dark,
    waitMs: values.wait === undefined ? DEFAULT_WAIT_MS : parseWait(values.wait),
  });
  return `Saved ${result.path} (${result.width}x${result.height})`;
}

// Accepts full URLs, local files and bare hosts such as localhost:5173.
export function toUrl(target: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target) || target.startsWith('about:')) return target;
  if (existsSync(target)) return pathToFileURL(resolve(target)).href;
  return `http://${target}`;
}

export function parseSize(size: string): { width: number; height: number } {
  const match = /^(\d+)x(\d+)$/.exec(size);
  const width = Number(match?.[1]);
  const height = Number(match?.[2]);
  if (!match || width < 1 || height < 1) throw new StripbayError('invalid', `Invalid --size "${size}", expected WxH`);
  return { width, height };
}

export function parseWait(wait: string): number {
  const ms = Number(wait);
  if (!Number.isInteger(ms) || ms < 0) throw new StripbayError('invalid', `Invalid --wait "${wait}", expected ms`);
  return ms;
}
