import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import SKILL from '../../skill/SKILL.md' with { type: 'text' };
import { claudeSkillsDir, commandLink, defaultHome, stripbayHome } from '../core/config';
import { homePath } from '../core/stripbay-journal';
import { packageOf, packagedApp } from '../desktop/app';
import { expectPositionals, parseCommand } from './args';

// stripbay setup: installs the skill agents read to work with Stripbay, as this Stripbay has it, and the stripbay
// command of a Stripbay.app.
export function setup(args: string[]): string {
  const { positionals } = parseCommand(args, {});
  expectPositionals('setup', positionals, 0, 0);
  return [
    ...setUpMachine().map((step) => step.line),
    'Next: stripbay doctor checks the rest, stripbay service install starts the server at login.',
  ].join('\n');
}

export interface SetupStep {
  line: string;
  changed: boolean; // false when it was in place already, or left as it is
}

// What agents need before they can work with Stripbay. The server of a Stripbay.app runs it at each start: the skill
// follows the version of the app, the command follows the app where it is. A package run on another home (a test)
// leaves the owner's command alone.
export function setUpMachine(): SetupStep[] {
  if (!packagedApp()) return [installSkill()];
  const command = stripbayHome() === defaultHome() ? linkCommand(realpathSync(process.execPath)) : notOwnHome();
  return [installSkill(), command];
}

// A skill folder that is a link (a checkout of Stripbay gives its own) is left as it is.
function installSkill(): SetupStep {
  const dir = join(claudeSkillsDir(), 'stripbay');
  const file = join(dir, 'SKILL.md');
  if (existsSync(dir) && lstatSync(dir).isSymbolicLink())
    return kept(`Skill: ${homePath(dir)} is a link, left as it is`);
  if (existsSync(file) && readFileSync(file, 'utf8') === SKILL) return kept(`Skill: ${homePath(file)} is up to date`);
  const verb = existsSync(file) ? 'updated' : 'installed';
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, SKILL);
  return { line: `Skill ${verb}: ${homePath(file)}`, changed: true };
}

// A link to the binary of the app. One to the binary of another Stripbay.app (moved, or replaced) follows this one;
// any other stripbay there is the owner's (a checkout of Stripbay) and stays.
function linkCommand(binary: string): SetupStep {
  const link = commandLink();
  const shown = homePath(link);
  const found = lstatOrNull(link);
  if (found && !found.isSymbolicLink()) return kept(`Command: ${shown} is another stripbay, left as it is`);
  const target = found ? readlinkSync(link) : null;
  if (target === binary) return kept(`Command: ${shown} is up to date`);
  if (target && !packageOf(target)) return kept(`Command: ${shown} links to another stripbay, left as it is`);
  mkdirSync(dirname(link), { recursive: true });
  rmSync(link, { force: true });
  symlinkSync(binary, link);
  return { line: `Command linked: ${shown} → ${homePath(binary)}`, changed: true };
}

function notOwnHome(): SetupStep {
  return kept(`Command: ${homePath(commandLink())} left as it is, for the home ${homePath(stripbayHome())}`);
}

function kept(line: string): SetupStep {
  return { line, changed: false };
}

function lstatOrNull(path: string) {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
}
