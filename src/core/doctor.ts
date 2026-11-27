import type { DoctorCheck, DoctorReport } from './types';

// Checks the machine Docket runs on: what it needs installed, recent enough and logged in. Never throws, what goes
// wrong is a check of the report.
export type Doctor = () => Promise<DoctorReport>;

// Docket starts its agents in the background (`claude --bg`), lists them with `claude agents --json --all` (the
// newest of what it relies on), in auto mode, with HTTP hooks.
export const CLAUDE_MINIMUM = '2.1.169';

// What the owner has to act on, the blocking checks first. An info check is optional: it never calls for anything.
export function problemsOf(report: DoctorReport | null): DoctorCheck[] {
  const checks = report?.checks ?? [];
  return [...checks.filter((check) => check.state === 'blocking'), ...checks.filter((c) => c.state === 'warning')];
}

// One line on what calls for the owner: the problem itself when there is one, else how many and which.
export function problemsLine(problems: DoctorCheck[]): string {
  const [first] = problems;
  if (!first) return 'Everything Docket needs is in place';
  if (problems.length === 1) return `${first.name}: ${first.message}`;
  return `${problems.length} problems: ${problems.map((problem) => problem.name).join(', ')}`;
}
