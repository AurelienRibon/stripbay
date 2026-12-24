import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { ROOT } from '../../src/server/spawn';
import { findBrowser } from '../../src/shot/browser';

// The demo the README is captured from: a preview of this checkout (scripts/preview.ts) under a name of its own,
// on fresh demo data each time, since the films act on it. Another capture names its own preview, so that both
// can run side by side.

const README_MEDIA = 'readme-media';
const LAUNCH_APPS = ['brickwise', 'deckbook', 'craftly', 'storm']; // the apps the films launch an agent in

// What is read of the checks of the machine (GET /api/doctor).
const DoctorSchema = z.object({ checks: z.array(z.object({ id: z.string(), state: z.string() })) }).nullable();

// Starts it and returns its URL. `built`: on the UI as last built, sooner.
export async function startDemo(name = README_MEDIA, { built = false } = {}): Promise<string> {
  const output = await preview(name, built ? ['--data'] : []);
  const url = /^Preview: (\S+)$/m.exec(output)?.[1];
  if (!url) throw new Error(`The preview gave no URL:\n${output}`);
  await installSkill(name, url);
  for (const app of LAUNCH_APPS) await giveRepository(name, app);
  return url;
}

export async function stopDemo(name = README_MEDIA): Promise<void> {
  await preview(name, ['--stop']);
}

// Where the preview of that name keeps its data: its $STRIPBAY_HOME.
export function demoHome(name = README_MEDIA): string {
  return `/tmp/stripbay-preview-${name}`;
}

// A preview has no skill in its Claude Code folder, and says so with a warning on every page: the captures
// show a machine that is ready. The server checks the machine as it starts, and a check asked meanwhile joins
// that one: it is asked again until it sees the skill.
async function installSkill(name: string, url: string): Promise<void> {
  const skills = join(demoHome(name), 'claude/skills');
  mkdirSync(skills, { recursive: true });
  symlinkSync(join(ROOT, 'skill'), join(skills, 'stripbay'));
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await fetch(`${url}/api/doctor`, { method: 'POST' });
    const report = DoctorSchema.parse(await response.json());
    if (report?.checks.some((check) => check.id === 'skill' && check.state === 'ok')) return;
    await Bun.sleep(250);
  }
  throw new Error('The demo does not see the skill installed in its Claude Code folder');
}

// The folders of the demo apps do not exist, and an agent is launched in a worktree of its app: the app gets a
// repository of its own, new each time: the worktrees of the agents launched before go with the old one.
async function giveRepository(name: string, app: string): Promise<void> {
  const home = demoHome(name);
  const repository = join(home, 'repositories', app);
  const author = ['-c', 'user.name=Demo', '-c', 'user.email=demo@example.com'];
  rmSync(repository, { recursive: true, force: true });
  await run(['git', 'init', '--quiet', '--initial-branch', 'main', repository]);
  await run(['git', '-C', repository, ...author, 'commit', '--quiet', '--allow-empty', '--message', 'Initial commit']);
  await run([process.execPath, 'src/cli/main.ts', 'app', 'edit', app, '--path', repository], { STRIPBAY_HOME: home });
}

// The seed renders its mockups with $CHROME: the browser of the captures does, when none is set.
function preview(name: string, flags: string[]): Promise<string> {
  const chrome = process.env.CHROME ?? findBrowser();
  return run([process.execPath, 'scripts/preview.ts', name, ...flags], { CHROME: chrome });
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
