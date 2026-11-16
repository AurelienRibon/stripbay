// The log of a GitHub Actions job, cut down to where it says what failed.

const TAIL_LINES = 200;
const ERROR_MARK = '##[error]';
const TIMESTAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;

// The id of the job behind a check, from its page: .../actions/runs/<run>/job/<job>. Null for the check of
// another CI.
export function jobIdOf(checkUrl: string | null): string | null {
  return /\/actions\/runs\/\d+\/job\/(\d+)/.exec(checkUrl ?? '')?.[1] ?? null;
}

// The last lines of the log up to its last error: what follows is the job tidying up after itself.
export function endOfFailedLog(log: string): string {
  const lines = log
    .trimEnd()
    .split('\n')
    .map((line) => line.replace(TIMESTAMP, ''));
  const lastError = lines.findLastIndex((line) => line.includes(ERROR_MARK));
  const end = lastError < 0 ? lines.length : lastError + 1;
  return lines.slice(Math.max(0, end - TAIL_LINES), end).join('\n');
}
