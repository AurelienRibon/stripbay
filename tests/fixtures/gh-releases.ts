#!/usr/bin/env bun
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// The GitHub CLI of the release tests: answers what src/release/github.ts asks gh from the JSON file $GH_RELEASES
// names, and keeps the files of each release in assets/<tag>/ next to it. Each call is written there too, so a test
// sees all that would have reached GitHub.

export interface FakeRelease {
  tag: string;
  draft: boolean;
  prerelease: boolean;
  latest: boolean;
  commit: string;
  notes: string;
}

export interface FakeGitHub {
  repo: string;
  releases: FakeRelease[];
  lost: string | null; // a file whose upload never arrives
  calls: string[][];
}

const VALUED = ['--repo', '--json', '--limit', '--pattern', '--dir', '--target', '--title', '--notes-file'];

const file = process.env.GH_RELEASES ?? '';
const state: FakeGitHub = JSON.parse(readFileSync(file, 'utf8'));
const args = Bun.argv.slice(2);
state.calls.push(args);
const { positionals, options } = parse(args.slice(2));

if (args[0] === 'api') commit(args[1] ?? '');
else if (options.get('--repo') !== state.repo) fail(`not ${state.repo}`);
else if (args[0] === 'release' && args[1] === 'list') list();
else if (args[0] === 'release' && args[1] === 'view') view();
else if (args[0] === 'release' && args[1] === 'download') download();
else if (args[0] === 'release' && args[1] === 'create') create();
else if (args[0] === 'release' && args[1] === 'edit') edit();
else if (args[0] === 'release' && args[1] === 'delete') remove();
else fail(`unknown command "${args.slice(0, 2).join(' ')}"`);
save();

function list(): void {
  const releases = state.releases.map((release) => ({
    tagName: release.tag,
    isDraft: release.draft,
    isPrerelease: release.prerelease,
  }));
  console.log(JSON.stringify(releases));
}

function view(): void {
  const release = found();
  const assets = assetNames(release.tag).map((name) => ({
    name,
    size: statSync(join(assetsOf(release.tag), name)).size,
    state: 'uploaded',
  }));
  console.log(JSON.stringify({ isDraft: release.draft, assets }));
}

function download(): void {
  const release = found();
  const pattern = new Bun.Glob(options.get('--pattern') ?? '*');
  const names = assetNames(release.tag).filter((name) => pattern.match(name));
  if (names.length === 0) fail('no assets match the file pattern');
  for (const name of names) copyFileSync(join(assetsOf(release.tag), name), join(options.get('--dir') ?? '.', name));
}

function create(): void {
  const [tag = '', ...files] = positionals;
  if (state.releases.some((release) => release.tag === tag)) fail('a release with the same tag name already exists');
  const notes = readFileSync(options.get('--notes-file') ?? '', 'utf8');
  const commit = options.get('--target') ?? '';
  state.releases.unshift({ tag, draft: options.has('--draft'), prerelease: false, latest: false, commit, notes });
  mkdirSync(assetsOf(tag), { recursive: true });
  for (const path of files) {
    if (basename(path) !== state.lost) copyFileSync(path, join(assetsOf(tag), basename(path)));
  }
}

function edit(): void {
  const release = found();
  if (options.get('--draft') === 'false') release.draft = false;
  if (options.has('--latest')) for (const other of state.releases) other.latest = other === release;
}

function remove(): void {
  const release = found();
  state.releases = state.releases.filter((other) => other !== release);
  rmSync(assetsOf(release.tag), { recursive: true, force: true });
}

// gh api repos/<owner>/<repo>/commits/<ref>
function commit(path: string): void {
  const tag = path.replace(`repos/${state.repo}/commits/`, '');
  const release = state.releases.find((candidate) => candidate.tag === tag && !candidate.draft);
  if (!release) fail(`No commit found for SHA: ${tag}`);
  console.log(JSON.stringify({ sha: release.commit }));
}

function found(): FakeRelease {
  const release = state.releases.find((candidate) => candidate.tag === positionals[0]);
  if (!release) fail('release not found');
  return release;
}

function assetsOf(tag: string): string {
  return join(dirname(file), 'assets', tag);
}

function assetNames(tag: string): string[] {
  return existsSync(assetsOf(tag)) ? [...new Bun.Glob('*').scanSync(assetsOf(tag))].sort() : [];
}

// --draft=false is a value, --draft and --latest are flags.
function parse(rest: string[]): { positionals: string[]; options: Map<string, string> } {
  const positionals: string[] = [];
  const options = new Map<string, string>();
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] ?? '';
    const [name = '', value] = arg.split('=', 2);
    if (!arg.startsWith('--')) positionals.push(arg);
    else if (value !== undefined) options.set(name, value);
    else if (VALUED.includes(arg)) options.set(arg, rest[++i] ?? '');
    else options.set(arg, '');
  }
  return { positionals, options };
}

function save(): void {
  writeFileSync(file, JSON.stringify(state, null, 2));
}

function fail(message: string): never {
  save();
  console.error(message);
  process.exit(1);
}
