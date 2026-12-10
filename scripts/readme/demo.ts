import { mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../src/server/spawn';
import { findBrowser } from '../../src/shot/browser';

// The demo the README is captured from: a preview of this checkout (scripts/preview.ts) under a name of its own,
// on fresh demo data each time, since the films act on it.

const NAME = 'readme-media';
const HOME = `/tmp/stripbay-preview-${NAME}`;
const LAUNCH_APP = 'brickwise'; // the app a film launches an agent in

// Starts it and returns its URL.
export async function startDemo(): Promise<string> {
  const output = await preview([]);
  const url = /^Preview: (\S+)$/m.exec(output)?.[1];
  if (!url) throw new Error(`The preview gave no URL:\n${output}`);
  await installSkill(url);
  await giveRepository(LAUNCH_APP);
  return url;
}

export async function stopDemo(): Promise<void> {
  await preview(['--stop']);
}

// A preview has no skill in its Claude Code folder, and says so with a warning on every page: the captures
// show a machine that is ready.
async function installSkill(url: string): Promise<void> {
  const skills = join(HOME, 'claude/skills');
  mkdirSync(skills, { recursive: true });
  symlinkSync(join(ROOT, 'skill'), join(skills, 'stripbay'));
  await fetch(`${url}/api/doctor`, { method: 'POST' });
}

// The folders of the demo apps do not exist, and an agent is launched in a worktree of its app: this one gets a
// repository of its own.
async function giveRepository(app: string): Promise<void> {
  const repository = join(HOME, 'repositories', app);
  const author = ['-c', 'user.name=Demo', '-c', 'user.email=demo@example.com'];
  await run(['git', 'init', '--quiet', '--initial-branch', 'main', repository]);
  await run(['git', '-C', repository, ...author, 'commit', '--quiet', '--allow-empty', '--message', 'Initial commit']);
  await run([process.execPath, 'src/cli/main.ts', 'app', 'edit', app, '--path', repository], { STRIPBAY_HOME: HOME });
}

// The seed renders its mockups with $CHROME: the browser of the captures does, when none is set.
function preview(flags: string[]): Promise<string> {
  const chrome = process.env.CHROME ?? findBrowser();
  return run([process.execPath, 'scripts/preview.ts', NAME, ...flags], { CHROME: chrome });
}

// Runs a command from the checkout and returns what it printed.
async function run(command: string[], env: Record<string, string> = {}): Promise<string> {
  const child = Bun.spawn(command, { cwd: ROOT, env: { ...process.env, ...env }, stderr: 'pipe' });
  const [output, errors, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`${command.join(' ')} failed:\n${errors || output}`);
  return output;
}
