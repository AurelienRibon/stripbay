import { existsSync } from 'node:fs';
import { artifactPath, getArtifact } from './artifacts';
import type { Store } from './db';
import { DocketError } from './errors';

// Shows the file of an artifact in the Finder, selected in its folder: from there, the owner hands it to anyone.

// The Finder of this machine.
export interface Finder {
  // Opens the folder of the file in a Finder window, the file selected. Resolves once the Finder has it.
  reveal(path: string): Promise<void>;
}

export async function revealArtifact(store: Store, finder: Finder | null, artifactId: number): Promise<void> {
  const artifact = getArtifact(store, artifactId);
  const path = artifactPath(store.home, artifact);
  if (!path) throw new DocketError('invalid', `Artifact ${artifactId} is a link, it has no file to show`);
  if (!finder) throw new DocketError('invalid', 'Docket shows no file in the Finder on this machine');
  if (!existsSync(path)) throw new DocketError('not_found', `The file of artifact ${artifactId} is gone: ${path}`);
  await finder.reveal(path);
}

// The Finder of a Mac, through `open -R`. Null elsewhere.
export function macFinder(): Finder | null {
  if (process.platform !== 'darwin') return null;
  return { reveal: (path) => openRevealing(path) };
}

const REVEAL_TIMEOUT_MS = 10_000;

async function openRevealing(path: string): Promise<void> {
  const child = Bun.spawn(['/usr/bin/open', '-R', path], {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
    timeout: REVEAL_TIMEOUT_MS,
  });
  const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
  if (code === 0) return;
  if (child.signalCode) throw new DocketError('failed', 'The Finder did not answer in time');
  throw new DocketError('failed', `The Finder did not open: ${stderr.trim() || `open failed with code ${code}`}`);
}
