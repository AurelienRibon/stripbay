import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { StripbayError } from '../core/errors';
import { formatBytes, type LargeFile, type NewRepository } from '../core/new-repository';
import { homePath } from '../core/stripbay-journal';
import { CommandError, run } from '../update/run';

// A folder in no git repository becomes one before an agent works in it, for owners who never used git: its
// agents then get a worktree, their work a history and a review, as in any repository. A folder that holds
// repositories (the parent of several) is left as it is.

// Kept out of git, the first commit and every one after: dependencies, builds, caches, secrets, system files, and
// the worktrees of the agents.
const IGNORED = [
  'node_modules/',
  'bower_components/',
  '.venv/',
  'venv/',
  '__pycache__/',
  '*.pyc',
  'dist/',
  'build/',
  'target/',
  '.next/',
  '.nuxt/',
  '.svelte-kit/',
  '.turbo/',
  '.cache/',
  '.parcel-cache/',
  'coverage/',
  'DerivedData/',
  '.gradle/',
  '*.log',
  '.env*',
  '!.env.example',
  '*.pem',
  '*.p12',
  '.DS_Store',
  'Thumbs.db',
  '.claude/worktrees/',
  '.claude/settings.local.json',
];

// Larger, a file stays out of git, named in .gitignore: a video, a dataset, an archive.
const LARGE_FILE_BYTES = 10e6;
// More, the folder is no project (a whole Documents folder): no repository is made in it.
const MAX_FILES = 20_000;
const MAX_BYTES = 500e6;

const IDENTITY = { 'user.name': 'Stripbay', 'user.email': 'stripbay@localhost' };
const FIRST_COMMIT = 'First commit: the folder as Stripbay found it';

// One at a time: two agents launched at once in the same folder would both make it.
let queue: Promise<unknown> = Promise.resolve();

// Makes the folder a repository on main, its content in a first commit, when it is in none and holds none. Null
// when there is nothing to do, else what was made, or why nothing was.
export function makeRepository(folder: string): Promise<NewRepository | null> {
  const made = queue.then(() => repositoryFor(folder));
  queue = made.catch(() => {});
  return made;
}

// Whether makeRepository would make the folder one.
export async function becomesRepository(folder: string): Promise<boolean> {
  const found = await survey(folder);
  return found !== null && 'largeFiles' in found;
}

async function repositoryFor(folder: string): Promise<NewRepository | null> {
  const found = await survey(folder);
  if (!found) return null;
  if ('why' in found) return { made: false, folder, why: found.why };
  const { commit, identity } = await initialize(folder, found.largeFiles);
  return { made: true, folder, commit, largeFiles: found.largeFiles, identity };
}

// What to keep out of the first commit of the folder, or why it gets none. Null when it is in a repository already, or
// holds some.
async function survey(folder: string): Promise<{ largeFiles: LargeFile[] } | { why: string } | null> {
  if (!(await outsideRepositories(folder))) return null;
  const home = homeRefusal(folder);
  if (home) return { why: home };
  const content = await contentOf(folder);
  if (content.holdsRepositories) return null;
  const heavy = heaviness(content);
  return heavy ? { why: heavy } : { largeFiles: content.largeFiles };
}

interface Content {
  holdsRepositories: boolean;
  files: number; // to commit, large ones left out
  bytes: number;
  largeFiles: LargeFile[];
}

// In a repository already, or with a .git git does not read: left alone. Only "not a git repository" tells a folder
// in none, any other refusal of git (a repository of another user) leaves it alone too.
async function outsideRepositories(folder: string): Promise<boolean> {
  if (existsSync(join(folder, '.git'))) return false;
  try {
    await run(['git', 'rev-parse', '--git-dir'], folder, { LC_ALL: 'C' });
    return false;
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    return /not a git repository/.test(error.output);
  }
}

// The home folder, and those above it, hold far more than a project.
function homeRefusal(folder: string): string | null {
  const home = homedir();
  if (folder === home) return 'it is the home folder, not a project';
  if (home.startsWith(folder.endsWith(sep) ? folder : folder + sep)) return 'it holds the home folder';
  return null;
}

// What a first commit would take of the folder, as git sees it with the ignores of Stripbay and those the folder
// has, before anything is written in it: listed against a repository made aside. A repository inside it shows as its
// folder, "app/".
async function contentOf(folder: string): Promise<Content> {
  const probe = mkdtempSync(join(tmpdir(), 'stripbay-probe-'));
  try {
    await run(['git', 'init', '--quiet', '--bare', probe], tmpdir());
    mkdirSync(join(probe, 'info'), { recursive: true });
    writeFileSync(join(probe, 'info', 'exclude'), `${IGNORED.join('\n')}\n`);
    const listing = ['--others', '--exclude-standard', '-z'];
    const listed = await run(['git', `--git-dir=${probe}`, `--work-tree=${folder}`, 'ls-files', ...listing], folder);
    return measured(folder, listed.split('\0').filter(Boolean));
  } catch (error) {
    throw refused(error, folder);
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}

function measured(folder: string, entries: string[]): Content {
  const content: Content = { holdsRepositories: false, files: 0, bytes: 0, largeFiles: [] };
  if (entries.some((entry) => entry.endsWith('/'))) return { ...content, holdsRepositories: true };
  if (entries.length > MAX_FILES) return { ...content, files: entries.length };
  for (const path of entries) {
    const bytes = lstatSync(join(folder, path), { throwIfNoEntry: false })?.size ?? 0;
    if (bytes > LARGE_FILE_BYTES) {
      content.largeFiles.push({ path, bytes });
    } else {
      content.files++;
      content.bytes += bytes;
    }
  }
  return content;
}

function heaviness({ files, bytes }: Content): string | null {
  const count = (n: number) => n.toLocaleString('en-US');
  if (files > MAX_FILES) return `${count(files)} files, more than ${count(MAX_FILES)} for a first commit`;
  if (bytes > MAX_BYTES) return `${formatBytes(bytes)}, more than ${formatBytes(MAX_BYTES)} for a first commit`;
  return null;
}

// The .gitignore first, then the repository on main and the folder in its first commit, unsigned and past the hooks:
// it is the folder as it was, nobody's work to check. Undone when git fails on the way, for the next launch to try
// again from the start.
async function initialize(folder: string, largeFiles: LargeFile[]): Promise<{ commit: string; identity: boolean }> {
  const gitignore = join(folder, '.gitignore');
  const before = existsSync(gitignore) ? readFileSync(gitignore, 'utf8') : null;
  try {
    writeFileSync(gitignore, ignoreFile(largeFiles, before));
    await git(folder, 'init', '--quiet', '--initial-branch=main');
    const identity = await setIdentity(folder);
    await git(folder, 'add', '--all');
    await git(folder, 'commit', '--quiet', '--no-verify', '--no-gpg-sign', '--message', FIRST_COMMIT);
    return { commit: await git(folder, 'rev-parse', 'HEAD'), identity };
  } catch (error) {
    rmSync(join(folder, '.git'), { recursive: true, force: true });
    if (before === null) rmSync(gitignore, { force: true });
    else writeFileSync(gitignore, before);
    throw refused(error, folder);
  }
}

// Stripbay's ignores come first: a .gitignore the folder had keeps the last word, its exceptions included.
function ignoreFile(largeFiles: LargeFile[], before: string | null): string {
  const lines = ['# Kept out of git by Stripbay: dependencies, builds, caches, secrets', ...IGNORED];
  if (largeFiles.length) lines.push('', '# Too large for git', ...largeFiles.map((file) => ignoreLine(file.path)));
  const block = `${lines.join('\n')}\n`;
  return before === null ? block : `${block}\n${before}`;
}

// The file alone, at the root, its name taken literally: "/clips/a [1].mp4" would otherwise be a pattern.
function ignoreLine(path: string): string {
  return `/${path.replace(/[\\*?[]/g, '\\$&').replace(/ +$/, (spaces) => spaces.replaceAll(' ', '\\ '))}`;
}

// Commits need a name and an email: what git has none of on this machine, the repository takes from Stripbay.
// Returns whether it did.
async function setIdentity(folder: string): Promise<boolean> {
  let set = false;
  for (const [key, value] of Object.entries(IDENTITY)) {
    if (await git(folder, 'config', '--get', key).catch(() => '')) continue;
    await git(folder, 'config', key, value);
    set = true;
  }
  return set;
}

// With what git or the file system said: the launch stops on it.
function refused(error: unknown, folder: string): StripbayError {
  const said = error instanceof Error ? error.message : String(error);
  const output = error instanceof CommandError ? error.output : '';
  return new StripbayError('failed', `Stripbay could not make ${homePath(folder)} a git repository: ${said}`, output);
}

async function git(dir: string, ...args: string[]): Promise<string> {
  return (await run(['git', ...args], dir)).trim();
}
