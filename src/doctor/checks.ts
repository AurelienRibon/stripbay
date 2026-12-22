import { existsSync, readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import SKILL from '../../skill/SKILL.md' with { type: 'text' };
import { embeddedFiles } from '../binary/embedded';
import { claudeBinary, claudeEnv } from '../claude/binary';
import { claudeUsageReader } from '../claude/usage';
import { shellWord } from '../cli/args';
import { claudeSkillsDir, commandLink, DEFAULT_PORT, homePort, movedPort } from '../core/config';
import { nowIso } from '../core/db';
import { CLAUDE_MINIMUM, type Doctor } from '../core/doctor';
import type { Forge } from '../core/pr-rules';
import type { CheckState, DoctorCheck, DoctorCheckId } from '../core/types';
import { installedApp } from '../desktop/app';
import { LOGIN_ITEMS_SETTINGS, loginState } from '../desktop/login';
import { ghBinary } from '../github/gh';
import { glabBinary } from '../gitlab/cli';
import { portUse, programName } from '../server/port';
import { ROOT } from '../server/spawn';
import { findBrowser } from '../shot/browser';
import { findFfmpeg } from '../shot/mp4';

// What Stripbay needs of the machine it runs on, checked for `stripbay doctor`, the server and its Settings page. The
// binaries are the ones Stripbay runs: $STRIPBAY_CLAUDE, $STRIPBAY_GH and $STRIPBAY_GLAB stand in for Claude Code, gh
// and glab. `port` is the one the server of the home listens on. gh and glab are optional, unless `needs` says that
// the owner's work is on their host (worksOn).
export function environmentDoctor(
  home: string,
  port: number = homePort(home),
  needs: (forge: Forge) => Promise<boolean> = async () => false,
): Doctor {
  return async () => {
    const checks = await Promise.all([
      gitCheck(),
      claudeChecks(),
      ghCheck(() => needs('github')),
      glabCheck(() => needs('gitlab')),
      skillCheck(),
      stripbayPathCheck(),
      serviceCheck(home),
      portCheck(home, port),
      browserCheck(),
      ffmpegCheck(),
    ]);
    return { checks: checks.flat(), checkedAt: nowIso() };
  };
}

const TIMEOUT_MS = 30_000;
const INSTALL_CLAUDE = 'curl -fsSL https://claude.ai/install.sh | bash';
const SKILL_SOURCE = join(ROOT, 'skill');
const SETUP = 'stripbay setup';
const INSTALL_SERVICE = 'stripbay service install';
const ADD_TO_PATH = `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc`;

async function gitCheck(): Promise<DoctorCheck> {
  const ran = await run(['git', '--version']);
  const version = /git version (\S+)/.exec(ran.output)?.[1];
  if (ran.code === 0 && version) return check('git', 'ok', version);
  return check('git', 'blocking', 'not installed: Stripbay works in git worktrees', 'xcode-select --install');
}

// Installed, then recent enough, then logged in: each step needs the one before, a failed one ends the list.
async function claudeChecks(): Promise<DoctorCheck[]> {
  const binary = installedClaude();
  if (binary.state !== 'ok') return [binary];
  const version = await claudeVersionCheck();
  if (version.state !== 'ok') return [binary, version];
  return [binary, version, await claudeLoginCheck()];
}

function installedClaude(): DoctorCheck {
  const binary = foundClaude();
  if (binary && existsSync(binary)) return check('claude', 'ok', homePath(binary));
  const missing = binary ? `not found at ${binary}` : 'not installed: Stripbay launches its agents with it';
  return check('claude', 'blocking', missing, INSTALL_CLAUDE);
}

async function claudeVersionCheck(): Promise<DoctorCheck> {
  const ran = await run([claudeBinary(), '--version'], claudeEnv());
  const version = /\d+\.\d+\.\d+/.exec(ran.output)?.[0];
  if (!version) return check('claude-version', 'blocking', `unknown: ${firstLine(ran.output)}`, INSTALL_CLAUDE);
  if (Bun.semver.satisfies(version, `>=${CLAUDE_MINIMUM}`)) return check('claude-version', 'ok', version);
  return check('claude-version', 'blocking', `${version}, Stripbay needs ${CLAUDE_MINIMUM} or later`, 'claude update');
}

// The probe of the usage: it answers only on a login that works.
async function claudeLoginCheck(): Promise<DoctorCheck> {
  try {
    const usage = await claudeUsageReader()();
    return check('claude-login', 'ok', usage?.plan ? `logged in, ${usage.plan} plan` : 'logged in, no plan limits');
  } catch (error) {
    return check('claude-login', 'blocking', messageOf(error), 'claude auth login');
  }
}

async function ghCheck(needsGh: () => Promise<boolean>): Promise<DoctorCheck> {
  const absent = async (found: string, fix: string) =>
    (await needsGh())
      ? check('gh', 'warning', `${found}: needed for pull requests on GitHub`, fix)
      : check('gh', 'info', `${found}: optional, for pull requests on GitHub`, fix);
  const binary = ghBinary();
  if (!binary || !existsSync(binary)) {
    return absent(binary ? `not found at ${binary}` : 'not installed', 'brew install gh');
  }
  const ran = await run([binary, 'auth', 'status'], { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' });
  const account = /Logged in to \S+ (?:account|as) (\S+)/.exec(ran.output)?.[1];
  if (ran.code === 0) return check('gh', 'ok', account ? `logged in as ${account}` : 'logged in');
  return absent('not logged in', 'gh auth login');
}

// glab says a line per GitLab it is logged in to, and fails when one of the logins expired.
async function glabCheck(needsGlab: () => Promise<boolean>): Promise<DoctorCheck> {
  const absent = async (found: string, fix: string) =>
    (await needsGlab())
      ? check('glab', 'warning', `${found}: needed for merge requests on GitLab`, fix)
      : check('glab', 'info', `${found}: optional, for merge requests on GitLab`, fix);
  const binary = glabBinary();
  if (!binary || !existsSync(binary)) {
    return absent(binary ? `not found at ${binary}` : 'not installed', 'brew install glab');
  }
  const ran = await run([binary, 'auth', 'status'], { ...process.env, NO_COLOR: '1', GLAB_CHECK_UPDATE: 'false' });
  const logins = [...ran.output.matchAll(/Logged in to (\S+) as (\S+)/g)].map(([, host, user]) => `${user} on ${host}`);
  if (ran.code === 0) {
    return check('glab', 'ok', logins.length ? `logged in as ${logins.join(', ')}` : 'logged in');
  }
  return absent(logins.length ? 'a login expired' : 'not logged in', 'glab auth login');
}

// The skill agents read to work with Stripbay, as this Stripbay has it. The owner's is a link to the checkout, a binary
// writes the one it carries.
function skillCheck(): DoctorCheck {
  const binary = embeddedFiles() !== null;
  const installed = join(claudeSkillsDir(), 'stripbay');
  const file = join(installed, 'SKILL.md');
  const source = join(SKILL_SOURCE, 'SKILL.md');
  if (!existsSync(file)) {
    const link = `mkdir -p ${shellPath(claudeSkillsDir())} && ln -sfn ${shellPath(SKILL_SOURCE)} ${shellPath(installed)}`;
    const fix = binary ? SETUP : link;
    return check('skill', 'warning', 'not installed: agents do not know how to work with Stripbay', fix);
  }
  // From the sources, the checkout may have moved on since this server started: its file is the truth.
  const current = binary ? SKILL : readFileSync(source, 'utf8');
  if (readFileSync(file, 'utf8') === current) return check('skill', 'ok', 'up to date');
  const fix = binary ? SETUP : `cp ${shellPath(source)} ${shellPath(file)}`;
  return check('skill', 'warning', 'out of date: agents follow an older way of working with Stripbay', fix);
}

// Agents call `stripbay` by name, in the shell of the owner. A server launchd starts has a bare PATH: the owner's
// shell then says where it is. Stripbay.app links it where Claude Code's installer puts claude, which is in PATH
// once claude is.
async function stripbayPathCheck(): Promise<DoctorCheck> {
  const found = Bun.which('stripbay', { PATH: process.env.PATH ?? '' }) ?? (await inOwnerShell('stripbay'));
  if (found) return check('stripbay-path', 'ok', homePath(found));
  const link = commandLink();
  if (existsSync(link)) {
    const folder = `${homePath(dirname(link))} is not in PATH: agents call stripbay by name`;
    return check('stripbay-path', 'warning', folder, ADD_TO_PATH);
  }
  const self = embeddedFiles() ? process.execPath : join(ROOT, 'bin/stripbay');
  const fix = `ln -sf ${shellPath(self)} ${shellPath(link)}`;
  return check('stripbay-path', 'warning', 'not in PATH: agents call stripbay by name', fix);
}

// Stripbay.app starts the server at login once it opens at login, which only the app can tell.
async function serviceCheck(home: string): Promise<DoctorCheck> {
  const app = installedApp(home);
  try {
    const state = app ? await loginState(app) : 'off';
    if (state === 'on') return check('service', 'ok', 'Stripbay.app starts the server at login');
    if (state === 'approval') {
      const waiting = 'Stripbay.app waits for you to allow it in Login Items';
      return check('service', 'warning', waiting, `open ${LOGIN_ITEMS_SETTINGS}`);
    }
    if (state === null) return check('service', 'info', 'Stripbay.app cannot tell, it is built from older sources');
    return check('service', 'info', 'the server does not start at login', INSTALL_SERVICE);
  } catch (error) {
    return check('service', 'warning', messageOf(error), INSTALL_SERVICE);
  }
}

// A server that left 7878 to another program is found on its port by all of Stripbay: nothing to fix. It takes
// 7878 again at the first start that finds it free.
async function portCheck(home: string, port: number): Promise<DoctorCheck> {
  if (port !== movedPort(home)) return check('port', 'ok', String(port));
  const usual = await portUse(home, DEFAULT_PORT);
  if (usual.state === 'taken') {
    return check('port', 'info', `${port}, as ${programName(usual.by)} uses ${DEFAULT_PORT}`);
  }
  return check('port', 'info', `${port} until Stripbay starts again: ${DEFAULT_PORT} is free now`);
}

function browserCheck(): DoctorCheck {
  try {
    return check('browser', 'ok', homePath(findBrowser()));
  } catch (error) {
    // A $STRIPBAY_BROWSER that points nowhere says so, the rest is a browser to install.
    const message = process.env.STRIPBAY_BROWSER ? messageOf(error) : 'none: stripbay shot takes no screenshot';
    return check('browser', 'info', message, 'bunx playwright install chromium-headless-shell');
  }
}

function ffmpegCheck(): DoctorCheck {
  try {
    return check('ffmpeg', 'ok', homePath(findFfmpeg()));
  } catch (error) {
    const message = process.env.STRIPBAY_FFMPEG ? messageOf(error) : 'none: stripbay clip films GIFs only, no MP4';
    return check('ffmpeg', 'info', message, 'brew install ffmpeg');
  }
}

const NAMES: Record<DoctorCheckId, string> = {
  git: 'git',
  claude: 'Claude Code',
  'claude-version': 'Claude Code version',
  'claude-login': 'Claude Code login',
  gh: 'GitHub CLI',
  glab: 'GitLab CLI',
  skill: 'Stripbay skill',
  'stripbay-path': 'stripbay command',
  service: 'Start at login',
  port: 'Server port',
  browser: 'Screenshot browser',
  ffmpeg: 'Clip encoder',
};

function check(id: DoctorCheckId, state: CheckState, message: string, fix: string | null = null): DoctorCheck {
  return { id, name: NAMES[id], state, message, fix: state === 'ok' ? null : fix };
}

// The Claude Code Stripbay runs, null when none is installed. $STRIPBAY_CLAUDE may point to a missing file.
function foundClaude(): string | null {
  try {
    return claudeBinary();
  } catch {
    return null;
  }
}

interface Ran {
  code: number; // -1 when it could not start
  output: string; // stdout, then stderr
}

async function run(argv: string[], env: Record<string, string | undefined> = process.env): Promise<Ran> {
  try {
    const child = Bun.spawn(argv, {
      cwd: tmpdir(),
      env,
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: TIMEOUT_MS,
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, output: `${stdout}\n${stderr}`.trim() };
  } catch (error) {
    return { code: -1, output: messageOf(error) };
  }
}

// Where the owner's interactive shell finds a command, null when it does not.
async function inOwnerShell(command: string): Promise<string | null> {
  const ran = await run([process.env.SHELL || '/bin/zsh', '-ilc', `command -v ${command}`]);
  const path = ran.output.split('\n').find((line) => line.startsWith('/'));
  return ran.code === 0 && path ? path : null;
}

// A path as the owner reads it: ~ for the home folder.
function homePath(path: string): string {
  const home = homedir();
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

// A path in a command to paste: ~ stays outside the quotes, where the shell expands it.
function shellPath(path: string): string {
  const home = homedir();
  return path.startsWith(`${home}/`) ? `~/${shellWord(path.slice(home.length + 1))}` : shellWord(path);
}

function firstLine(text: string): string {
  return text.trim().split('\n')[0] || 'no output';
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
