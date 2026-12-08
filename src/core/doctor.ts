import type { CheckState, DoctorCheck, DoctorReport } from './types';

// Checks the machine Stripbay runs on: what it needs installed, recent enough and logged in. What is wrong with the
// machine is a check of the report: it throws only on a bug of its own.
export type Doctor = () => Promise<DoctorReport>;

// Stripbay starts its agents in the background (`claude --bg`), lists them with `claude agents --json --all` (the
// newest of what it relies on), in auto mode, with HTTP hooks.
export const CLAUDE_MINIMUM = '2.1.169';

// What the owner has to act on, the blocking checks first. An info check is optional: it never calls for anything.
export function problemsOf(report: DoctorReport | null): DoctorCheck[] {
  const inState = (state: CheckState) => (report?.checks ?? []).filter((check) => check.state === state);
  return [...inState('blocking'), ...inState('warning')];
}

// One line on what calls for the owner: the problem itself when there is one, else how many and which.
export function problemsLine(problems: DoctorCheck[]): string {
  const [first] = problems;
  if (!first) return 'Everything Stripbay needs is in place';
  if (problems.length === 1) return `${first.name}: ${first.message}`;
  return `${problems.length} problems: ${problems.map((problem) => problem.name).join(', ')}`;
}
