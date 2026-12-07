import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import SKILL from '../../skill/SKILL.md' with { type: 'text' };
import { claudeSkillsDir } from '../core/config';
import { homePath } from '../core/docket-journal';
import { expectPositionals, parseCommand } from './args';

// docket setup: installs the skill agents read to work with Docket, as this Docket has it.
export function setup(args: string[]): string {
  const { positionals } = parseCommand(args, {});
  expectPositionals('setup', positionals, 0, 0);
  return [
    installSkill(),
    'Next: docket doctor checks the rest, docket service install starts the server at login.',
  ].join('\n');
}

// A skill folder that is a link (a checkout of Docket gives its own) is left as it is.
function installSkill(): string {
  const dir = join(claudeSkillsDir(), 'docket');
  const file = join(dir, 'SKILL.md');
  if (existsSync(dir) && lstatSync(dir).isSymbolicLink()) return `Skill: ${homePath(dir)} is a link, left as it is`;
  if (existsSync(file) && readFileSync(file, 'utf8') === SKILL) return `Skill: ${homePath(file)} is up to date`;
  const verb = existsSync(file) ? 'updated' : 'installed';
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, SKILL);
  return `Skill ${verb}: ${homePath(file)}`;
}
