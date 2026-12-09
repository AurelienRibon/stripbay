import { tmpdir } from 'node:os';
import { z } from 'zod';
import { REPO } from '../desktop/product';
import { ghBinary } from '../github/gh';
import { runLong } from '../update/run';

// The GitHub Releases of Stripbay, through the GitHub CLI and the owner's login. $STRIPBAY_GH stands in for it.

export interface Release {
  tag: string;
  draft: boolean;
  prerelease: boolean;
}

export interface Asset {
  name: string;
  size: number;
  state: string; // "uploaded" once whole
}

export interface NewRelease {
  tag: string;
  target: string; // the commit the tag will name, created when the release is published
  title: string;
  notes: string; // a Markdown file
  files: string[];
}

const ReleaseList = z.array(z.object({ tagName: z.string(), isDraft: z.boolean(), isPrerelease: z.boolean() }));
const ReleaseView = z.object({
  isDraft: z.boolean(),
  assets: z.array(z.object({ name: z.string(), size: z.number(), state: z.string() })),
});
const Commit = z.object({ sha: z.string() });

export async function listReleases(): Promise<Release[]> {
  const output = await release(['list', '--json', 'tagName,isDraft,isPrerelease', '--limit', '1000']);
  return ReleaseList.parse(JSON.parse(output)).map((item) => ({
    tag: item.tagName,
    draft: item.isDraft,
    prerelease: item.isPrerelease,
  }));
}

export async function releaseAssets(tag: string): Promise<{ draft: boolean; assets: Asset[] }> {
  const view = ReleaseView.parse(JSON.parse(await release(['view', tag, '--json', 'isDraft,assets'])));
  return { draft: view.isDraft, assets: view.assets };
}

export async function downloadAssets(tag: string, pattern: string, folder: string): Promise<void> {
  await release(['download', tag, '--pattern', pattern, '--dir', folder]);
}

// The commit a published tag names.
export async function commitOfTag(tag: string): Promise<string> {
  return Commit.parse(JSON.parse(await gh(['api', `repos/${REPO}/commits/${tag}`]))).sha;
}

// A draft has no tag yet, and nobody but the owner sees it.
export async function createDraft(draft: NewRelease): Promise<void> {
  const { tag, target, title, notes, files } = draft;
  await release(['create', tag, '--draft', '--target', target, '--title', title, '--notes-file', notes, ...files]);
}

export async function publishDraft(tag: string): Promise<void> {
  await release(['edit', tag, '--draft=false', '--latest']);
}

export async function deleteRelease(tag: string): Promise<void> {
  await release(['delete', tag, '--yes']);
}

// Outside any repository, so gh reads the repo from --repo only.
async function release(args: string[]): Promise<string> {
  return gh(['release', ...args, '--repo', REPO]);
}

// Uploads take as long as they take.
async function gh(args: string[]): Promise<string> {
  const binary = ghBinary();
  if (!binary) throw new Error('The GitHub CLI (gh) is not installed: versions are published with it');
  return runLong([binary, ...args], tmpdir());
}
