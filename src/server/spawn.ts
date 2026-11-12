import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = join(import.meta.dir, '../..');
export const SERVER_MAIN = join(import.meta.dir, 'main.ts');

export function serverLog(home: string): string {
  return join(home, 'server.log');
}

// Starts a server of its own, outliving this process, that logs to <home>/server.log. Returns its pid.
export function spawnServer(home: string, port: number): number | undefined {
  const log = openSync(serverLog(home), 'a');
  const child = spawn(process.execPath, [SERVER_MAIN], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, DOCKET_HOME: home, DOCKET_PORT: String(port) },
  });
  child.unref();
  return child.pid;
}
