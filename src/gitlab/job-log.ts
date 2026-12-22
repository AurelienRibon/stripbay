// The log (trace) of a GitLab CI job, cut down to where it says what failed.

const TAIL_LINES = 200;
const SECTION = /section_(?:start|end):\d+:[^\r\n]*\r?/g; // what the page folds
const COLORS = /\x1b\[[\d;]*[A-Za-z]/g; // what a terminal reads as colors
const TIMESTAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z \d\d[OE][+ ]?/gm;

// The id of the job behind a check, from its page: .../-/jobs/<job>. Null for the check of another CI.
export function jobIdOf(checkUrl: string | null): string | null {
  return /\/-\/jobs\/(\d+)/.exec(checkUrl ?? '')?.[1] ?? null;
}

// The last lines of the log, as plain text: a job ends on what made it fail.
export function endOfTrace(log: string): string {
  const plain = log.replace(TIMESTAMP, '').replace(SECTION, '').replace(COLORS, '').replaceAll('\r', '').trimEnd();
  return plain.split('\n').slice(-TAIL_LINES).join('\n');
}
