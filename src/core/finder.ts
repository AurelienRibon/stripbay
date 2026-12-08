import { existsSync } from 'node:fs';
import { artifactPath, getArtifact } from './artifacts';
import type { Store } from './db';
import { StripbayError } from './errors';
import { getPin, pinPath } from './pins';

// Shows a stored file in the Finder, selected in its folder: from there, the owner hands it to anyone.

// The Finder of this machine.
export interface Finder {
  // Opens the folder of the file in a Finder window, the file selected. Resolves once the Finder has it.
  reveal(path: string): Promise<void>;
}

// The copy of the artifact Stripbay keeps in <home>/artifacts/<ticket>/.
export async function revealArtifact(store: Store, finder: Finder | null, artifactId: number): Promise<void> {
  const artifact = getArtifact(store, artifactId);
  await revealFile(finder, artifactPath(store.home, artifact), `Artifact ${artifactId}`);
}

// The copy of the pin in <home>/pins/<app>/, under the name the artifact was given.
export async function revealPin(store: Store, finder: Finder | null, pinId: number): Promise<void> {
  const pin = getPin(store, pinId);
  await revealFile(finder, pinPath(store.home, pin), `Pin ${pinId}`);
}

// The Finder of a Mac, through `open -R`. Null elsewhere.
export function macFinder(): Finder | null {
  if (process.platform !== 'darwin') return null;
  return { reveal: (path) => openRevealing(path) };
}

// `path` is null for a link. `what` names its owner in the errors.
async function revealFile(finder: Finder | null, path: string | null, what: string): Promise<void> {
  if (!path) throw new StripbayError('invalid', `${what} is a link, it has no file to show`);
  if (!finder) throw new StripbayError('invalid', 'Stripbay shows no file in the Finder on this machine');
  if (!existsSync(path)) throw new StripbayError('not_found', `${what} has no file left: ${path}`);
  await finder.reveal(path);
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
  if (child.signalCode) throw new StripbayError('failed', 'The Finder did not answer in time');
  throw new StripbayError('failed', `The Finder did not open: ${stderr.trim() || `open failed with code ${code}`}`);
}
