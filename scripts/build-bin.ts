#!/usr/bin/env bun
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { compileCommand } from '../src/desktop/app';
import { ROOT } from '../src/server/spawn';
import { run } from '../src/update/run';

// Stripbay as one executable for macOS on Apple Silicon: `bun run build:bin [--out <file>]`, by default
// build/stripbay-darwin-arm64. It carries the UI built, Stripbay.app compiled and the skill: copied alone on a Mac,
// it runs the CLI and the server. Everything it is made of is built aside: web/dist, the UI the sources serve,
// stays as it is.

const BUN = process.execPath;
const WEB = join(ROOT, 'web');

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const out = values.out ?? join(ROOT, 'build', 'stripbay-darwin-arm64');
const work = mkdtempSync(join(tmpdir(), 'stripbay-bin-'));
try {
  await buildBinary(out, work);
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`${out} (${Math.round(statSync(out).size / 1e6)} MB)`);

async function buildBinary(out: string, work: string): Promise<void> {
  await run([BUN, 'install', '--frozen-lockfile'], ROOT);
  await run([BUN, 'install', '--frozen-lockfile'], WEB);
  const web = join(work, 'web');
  await run([BUN, '--bun', 'run', 'build', '--outDir', web, '--emptyOutDir'], WEB);
  const desktopApp = join(work, 'stripbay-app');
  await run(compileCommand(desktopApp), work);
  const entry = join(work, 'entry.ts');
  writeFileSync(entry, entrySource(await commitOf(ROOT), web, webFiles(web), desktopApp));
  mkdirSync(dirname(out), { recursive: true });
  // Stripbay runs in the folders of other projects: their .env and bunfig.toml are none of its business.
  const flags = ['--target=bun-darwin-arm64', '--no-compile-autoload-dotenv', '--no-compile-autoload-bunfig'];
  await run([BUN, 'build', '--compile', ...flags, entry, '--outfile', out], ROOT);
  // Bun appends what the binary carries after the linker signed it: signed again, or macOS sees modified code.
  await run(['codesign', '--force', '--sign', '-', out], ROOT);
}

// The entry of the binary: it registers the files it carries, then runs the CLI.
function entrySource(commit: string, web: string, files: string[], desktopApp: string): string {
  const q = (text: string) => JSON.stringify(text);
  const webMap = files.map((file, index) => `${q(file)}: web${index}`).join(', ');
  return [
    '// Written by scripts/build-bin.ts.',
    `import { embed } from ${q(join(ROOT, 'src/binary/embedded.ts'))};`,
    `import { runCli } from ${q(join(ROOT, 'src/cli/main.ts'))};`,
    ...files.map((file, index) => `import web${index} from ${q(join(web, file))} with { type: 'file' };`),
    `import desktopApp from ${q(desktopApp)} with { type: 'file' };`,
    '',
    `embed({ commit: ${q(commit)}, web: { ${webMap} }, desktopApp });`,
    'runCli(Bun.argv.slice(2));',
    '',
  ].join('\n');
}

function webFiles(web: string): string[] {
  return [...new Bun.Glob('**/*').scanSync({ cwd: web, onlyFiles: true })].sort();
}

// The short commit, with -dirty when the checkout has changes the binary carries but no commit names.
async function commitOf(root: string): Promise<string> {
  const commit = (await run(['git', 'rev-parse', '--short', 'HEAD'], root)).trim();
  const changes = (await run(['git', 'status', '--porcelain'], root)).trim();
  return changes ? `${commit}-dirty` : commit;
}
