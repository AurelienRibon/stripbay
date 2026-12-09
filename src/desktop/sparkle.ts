import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { run } from '../update/run';
import { PRODUCT_NAME } from './product';

// Sparkle, which updates Stripbay.app as people download it: the framework the app links, and the tools that sign
// and list its versions (bin/sign_update, bin/generate_appcast). Downloaded at a fixed version by the build, checked
// against its checksum, and kept in the user's caches: it never enters the repo.
export const SPARKLE_VERSION = '2.8.1';
const ARCHIVE = `Sparkle-${SPARKLE_VERSION}.tar.xz`;
const ARCHIVE_URL = `https://github.com/sparkle-project/Sparkle/releases/download/${SPARKLE_VERSION}/${ARCHIVE}`;
const ARCHIVE_SHA256 = '5cddb7695674ef7704268f38eccaee80e3accbf19e61c1689efff5b6116d85be';

// The folder of the release: Sparkle.framework, bin/. Downloads it the first time.
export async function sparkle(): Promise<string> {
  const folder = join(homedir(), 'Library', 'Caches', PRODUCT_NAME, `Sparkle-${SPARKLE_VERSION}`);
  if (existsSync(join(folder, 'Sparkle.framework'))) return folder;
  const partial = `${folder}.partial-${process.pid}`;
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(partial, { recursive: true });
  try {
    const archive = join(partial, ARCHIVE);
    await Bun.write(archive, await download(ARCHIVE_URL));
    await run(['tar', '-xJf', archive, '-C', partial], partial);
    rmSync(archive);
    // Another build may have finished first: its copy is as good.
    if (!existsSync(folder)) renameSync(partial, folder);
  } finally {
    rmSync(partial, { recursive: true, force: true });
  }
  return folder;
}

export function sparkleFramework(folder: string): string {
  return join(folder, 'Sparkle.framework');
}

async function download(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Sparkle ${SPARKLE_VERSION}: ${url} answered ${response.status}`);
  const bytes = await response.arrayBuffer();
  const sum = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
  if (sum !== ARCHIVE_SHA256)
    throw new Error(`Sparkle ${SPARKLE_VERSION}: ${url} has checksum ${sum}, not ${ARCHIVE_SHA256}`);
  return bytes;
}
