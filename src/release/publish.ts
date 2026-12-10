import { statSync } from 'node:fs';
import { basename } from 'node:path';
import { createDraft, deleteRelease, publishDraft, releaseAssets, type Asset, type NewRelease } from './github';

// A version goes online in one step: its draft gets every file first, each checked whole on GitHub, then the draft
// is published as the latest release. Until then …/releases/latest/download/appcast.xml serves the previous version's
// appcast, never one whose files are missing. A draft that fails on the way is deleted: nobody saw it.
export async function publishRelease(release: NewRelease): Promise<void> {
  try {
    await createDraft(release);
    const { draft, assets } = await releaseAssets(release.tag);
    const problems = assetProblems(release.files, assets);
    if (!draft) problems.push(`${release.tag} is not a draft`);
    if (problems.length > 0) throw new Error(`The draft of ${release.tag} is not ready: ${problems.join('; ')}`);
    await publishDraft(release.tag);
  } catch (error) {
    await deleteDraft(release.tag);
    throw error;
  }
}

// Each file on GitHub, whole: its name, its size. Nothing else, so the release holds what the appcast lists.
function assetProblems(files: string[], assets: Asset[]): string[] {
  const problems = files.flatMap((file) => {
    const name = basename(file);
    const asset = assets.find((candidate) => candidate.name === name);
    if (!asset) return [`${name} is missing`];
    if (asset.state !== 'uploaded' || asset.size !== statSync(file).size) return [`${name} is not whole`];
    return [];
  });
  const names = new Set(files.map((file) => basename(file)));
  const extra = assets.filter((asset) => !names.has(asset.name)).map((asset) => `${asset.name} was not expected`);
  return [...problems, ...extra];
}

// Only a draft: a published release stays, whatever happened after. A draft that GitHub keeps all the same, the
// next run names, with the command that deletes it.
async function deleteDraft(tag: string): Promise<void> {
  const left = await releaseAssets(tag).catch(() => null);
  if (left?.draft) await deleteRelease(tag).catch(() => {});
}
