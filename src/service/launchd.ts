import { homedir } from 'node:os';
import { join } from 'node:path';
import { DocketError } from '../core/errors';

// The label `docket service install` gives the server's job by default.
export const SERVER_LABEL = 'dev.docket.server';

// A per-user macOS LaunchAgent, managed with launchctl in the gui/<uid> domain.
export interface LaunchAgent {
  label: string;
  program: string[]; // absolute executable, then its arguments
  workingDirectory: string;
  logPath: string; // stdout and stderr
  env: Record<string, string>;
}

// Started at login, restarted whenever it exits.
export function plistXml(agent: LaunchAgent): string {
  const env = Object.entries(agent.env).map(
    ([key, value]) => `      ${tag('key', key)}\n      ${tag('string', value)}`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key>
    ${tag('string', agent.label)}
    <key>ProgramArguments</key>
    <array>
${agent.program.map((arg) => `      ${tag('string', arg)}`).join('\n')}
    </array>
    <key>WorkingDirectory</key>
    ${tag('string', agent.workingDirectory)}
    <key>EnvironmentVariables</key>
    <dict>
${env.join('\n')}
    </dict>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    ${tag('string', agent.logPath)}
    <key>StandardErrorPath</key>
    ${tag('string', agent.logPath)}
  </dict>
</plist>
`;
}

export function plistPath(label: string): string {
  return join(homedir(), 'Library/LaunchAgents', `${label}.plist`);
}

export function bootstrap(path: string): void {
  launchctl('bootstrap', domain(), path);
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
  throw new DocketError('conflict', `launchctl ${args[0]} failed: ${output || `exit code ${result.exitCode}`}`);
}

function domain(): string {
  if (!process.getuid) throw new DocketError('invalid', 'docket service needs macOS');
  return `gui/${process.getuid()}`;
}

function tag(name: string, value: string): string {
  const escaped = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<${name}>${escaped}</${name}>`;
}
