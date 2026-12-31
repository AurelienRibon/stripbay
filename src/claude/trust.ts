import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { z } from 'zod';
import type { FolderTrust } from '../core/app-setup';
import { claudeStateFile } from '../core/config';
import { becomesRepository } from '../git/repository';
import { mainCheckout } from '../git/tidy';

// Claude Code starts no background agent in a folder its owner has not accepted in its trust dialog, which only a
// terminal shows. What he accepted is in its state file, by folder, read here with the rules of Claude Code:
// - a repository counts as a whole, worktrees included, under its main checkout: trusting a folder above it is not
//   enough
// - any other folder is covered by a trusted folder above it, until Stripbay makes it a repository for its first agent
// - the home folder is trusted for one session at a time, never for an agent
// https://code.claude.com/docs/en/permissions#project-allow-rules-and-workspace-trust
export function trustReader(): (folder: string) => Promise<FolderTrust | null> {
  // Asked again every few seconds while the owner has not answered, and it lists the whole folder.
  const willBeRepository = new Map<string, Promise<boolean>>();
  const becomes = (folder: string) => {
    const known = willBeRepository.get(folder) ?? becomesRepository(folder);
    willBeRepository.set(folder, known);
    return known;
  };
  return async (folder) => {
    const repository = await mainCheckout(folder);
    const root = repository ?? folder;
    if (root === homedir()) return 'home';
    const trusted = trustedFolders();
    if (!trusted) return null;
    if (trusted.has(root)) return 'trusted';
    if (repository || !foldersAbove(root).some((above) => trusted.has(above))) return 'untrusted';
    return (await becomes(root)) ? 'untrusted' : 'trusted';
  };
}

// Null when the file does not read as expected: Claude Code is writing it, or keeps its trust another way.
function trustedFolders(): Set<string> | null {
  const file = claudeStateFile();
  if (!existsSync(file)) return new Set();
  try {
    const { projects } = State.parse(JSON.parse(readFileSync(file, 'utf8')));
    return new Set(Object.keys(projects).filter((folder) => projects[folder]?.hasTrustDialogAccepted));
  } catch {
    return null;
  }
}

const State = z.object({
  projects: z.record(z.string(), z.object({ hasTrustDialogAccepted: z.boolean().optional() })).default({}),
});

function foldersAbove(folder: string): string[] {
  const above = dirname(folder);
  return above === folder ? [] : [above, ...foldersAbove(above)];
}
