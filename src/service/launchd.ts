import { StripbayError } from '../core/errors';

// Whether this process is a job launchd keeps running: launchd names the job in its environment, and
// starts it again when it exits.
export function isLaunchdJob(): boolean {
  const label = process.env.XPC_SERVICE_NAME;
  return process.platform === 'darwin' && !!label && jobPid(label) === process.pid;
}

// The pid of the running job, 0 when loaded but not running, null when not loaded.
function jobPid(label: string): number | null {
  const result = Bun.spawnSync(['launchctl', 'print', `${domain()}/${label}`], { stdout: 'pipe', stderr: 'ignore' });
  if (result.exitCode !== 0) return null;
  return Number(/^\s*pid = (\d+)$/m.exec(result.stdout.toString())?.[1] ?? 0);
}

function domain(): string {
  if (!process.getuid) throw new StripbayError('invalid', 'launchd needs macOS');
  return `gui/${process.getuid()}`;
}
