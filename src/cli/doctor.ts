import { stripbayHome, stripbayPort } from '../core/config';
import { openStore } from '../core/db';
import { problemsLine, problemsOf } from '../core/doctor';
import type { DoctorCheck, DoctorReport } from '../core/types';
import { environmentDoctor } from '../doctor/checks';
import { worksOnGitHub } from '../doctor/on-github';
import { expectPositionals, JSON_OPTION, parseCommand } from './args';
import { toJson } from './format';

// stripbay doctor [--json]: what Stripbay needs of this machine, each check with its state and the command that fixes
// it. Exits with 1 while a blocking problem is left.
export async function doctor(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, JSON_OPTION);
  expectPositionals('doctor', positionals, 0, 0);
  const needsGh = () => worksOnGitHub(openStore());
  const report = await environmentDoctor(stripbayHome(), stripbayPort(), needsGh)();
  if (report.checks.some((check) => check.state === 'blocking')) process.exitCode = 1;
  return values.json ? toJson(report) : reportText(report);
}

// One line per check, its fix under it, then what calls for the owner.
function reportText(report: DoctorReport): string {
  const nameWidth = Math.max(...report.checks.map((check) => check.name.length));
  const lines = report.checks.flatMap((check) => checkLines(check, nameWidth));
  return [...lines, '', problemsLine(problemsOf(report))].join('\n');
}

const STATE_WIDTH = 'blocking'.length;

function checkLines(check: DoctorCheck, nameWidth: number): string[] {
  const line = `${check.state.padEnd(STATE_WIDTH)}  ${check.name.padEnd(nameWidth)}  ${check.message}`;
  if (!check.fix) return [line];
  return [line, `${' '.repeat(STATE_WIDTH + nameWidth + 4)}fix: ${check.fix}`];
}
