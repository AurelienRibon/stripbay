import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { StripbayError } from '../core/errors';
import { plistXml } from './plist';

// The label `stripbay service install` gives the job that opens Stripbay.app at login.
export const LOGIN_LABEL = 'dev.stripbay.app';

// A per-user macOS LaunchAgent that runs once at login: launchd reads it from ~/Library/LaunchAgents.
export interface LoginAgent {
  label: string;
  program: string[]; // absolute executable, then its arguments
}

export function loginAgentPlist(agent: LoginAgent): string {
  return plistXml({ Label: agent.label, ProgramArguments: agent.program, RunAtLoad: true });
}

// What the installed job runs, as its plist says: empty when it cannot be read, null when it is not installed.
export function loginAgentProgram(label: string): string[] | null {
  const path = plistPath(label);
  if (!existsSync(path)) return null;
  const read = ['/usr/bin/plutil', '-extract', 'ProgramArguments', 'json', '-o', '-', path];
  const result = Bun.spawnSync(read, { stdout: 'pipe', stderr: 'ignore' });
  return result.exitCode === 0 ? (JSON.parse(result.stdout.toString()) as string[]) : [];
}

export function plistPath(label: string): string {
  return join(homedir(), 'Library/LaunchAgents', `${label}.plist`);
}

export function bootout(label: string): void {
  launchctl('bootout', `${domain()}/${label}`);
}

// The pid of the running job, 0 when loaded but not running, null when not loaded.
export function jobPid(label: string): number | null {
  const result = Bun.spawnSync(['launchctl', 'print', `${domain()}/${label}`], { stdout: 'pipe', stderr: 'ignore' });
  if (result.exitCode !== 0) return null;
  return Number(/^\s*pid = (\d+)$/m.exec(result.stdout.toString())?.[1] ?? 0);
}

// Whether this process is a job launchd keeps running: launchd names the job in its environment, and
// starts it again when it exits.
export function isLaunchdJob(): boolean {
  const label = process.env.XPC_SERVICE_NAME;
  return process.platform === 'darwin' && !!label && jobPid(label) === process.pid;
}

function launchctl(...args: string[]): void {
  const result = Bun.spawnSync(['launchctl', ...args], { stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode === 0) return;
  const output = `${result.stderr.toString()} ${result.stdout.toString()}`.trim();
  throw new StripbayError('conflict', `launchctl ${args[0]} failed: ${output || `exit code ${result.exitCode}`}`);
}

function domain(): string {
  if (!process.getuid) throw new StripbayError('invalid', 'stripbay service needs macOS');
  return `gui/${process.getuid()}`;
}
