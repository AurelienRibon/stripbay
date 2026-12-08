import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { join } from 'node:path';
import { embeddedFiles } from '../binary/embedded';

export const ROOT = join(import.meta.dir, '../..');
export const SERVER_MAIN = join(import.meta.dir, 'main.ts');

// How to start a server of this Stripbay: the binary runs itself, the sources run with bun from the checkout.
// Neither reads a .env of the folder it runs in.
export interface ServerCommand {
  argv: [program: string, ...args: string[]];
  cwd: string;
}

export function serverCommand(home: string): ServerCommand {
  if (embeddedFiles()) return { argv: [process.execPath, 'serve'], cwd: home };
  return { argv: [process.execPath, '--no-env-file', SERVER_MAIN], cwd: ROOT };
}

export function serverLog(home: string): string {
  return join(home, 'server.log');
}

// Starts a server of its own, outliving this process, that logs to <home>/server.log. Returns its pid.
export function spawnServer(home: string, port: number): number | undefined {
  const log = openSync(serverLog(home), 'a');
  const { argv, cwd } = serverCommand(home);
  const [program, ...args] = argv;
  const child = spawn(program, args, {
    cwd,
    detached: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, STRIPBAY_HOME: home, STRIPBAY_PORT: String(port) },
  });
  child.unref();
  return child.pid;
}
