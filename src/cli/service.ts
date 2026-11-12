import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { docketHome, docketPort } from '../core/config';
import { DocketError } from '../core/errors';
import { bootout, bootstrap, jobPid, plistPath, plistXml } from '../service/launchd';
import { arg, expectPositionals, parseCommand } from './args';
import { usageOf } from './help';
import { ROOT, SERVER_MAIN } from '../server/spawn';
import { isUp } from './server';

const DEFAULT_LABEL = 'dev.docket.server';
const WAIT_MS = 10_000;

// docket service install|uninstall|status [--label <label>]: the server as a macOS LaunchAgent.
export async function service(args: string[]): Promise<string> {
  const { values, positionals } = parseCommand(args, { label: { type: 'string', default: DEFAULT_LABEL } });
  expectPositionals('service', positionals, 1, 1);
  if (process.platform !== 'darwin') throw new DocketError('invalid', 'docket service needs macOS (launchd)');
  const action = arg(positionals, 0);
  if (action === 'install') return install(values.label);
  if (action === 'uninstall') return uninstall(values.label);
  if (action === 'status') return status(values.label);
  throw new DocketError('invalid', usageOf('service'));
}

// Reinstalling replaces the running job, so it also applies a new DOCKET_HOME or DOCKET_PORT.
async function install(label: string): Promise<string> {
  const port = docketPort();
  if (jobPid(label) !== null) await stopJob(label, port);
  if (await isUp(port)) {
    throw new DocketError(
      'conflict',
      `A server already answers on port ${port}: stop it first (docket open starts one)`,
    );
  }
  const path = plistPath(label);
  const log = join(docketHome(), 'server.log');
  mkdirSync(dirname(path), { recursive: true });
  mkdirSync(docketHome(), { recursive: true });
  writeFileSync(
    path,
    plistXml({
      label,
      program: [process.execPath, '--no-env-file', SERVER_MAIN],
      workingDirectory: ROOT,
      logPath: log,
      env: passedEnv(),
    }),
  );
  bootstrap(path);
  const answering = await waitFor(() => isUp(port));
  const where = answering ? `http://localhost:${port} is up` : `the server does not answer yet, see ${log}`;
  return `Installed ${label}: ${where}. It starts at login and restarts if it stops.`;
}

async function uninstall(label: string): Promise<string> {
  const path = plistPath(label);
  const loaded = jobPid(label) !== null;
  if (!loaded && !existsSync(path)) return `${label} is not installed.`;
  if (loaded) await stopJob(label, docketPort());
  rmSync(path, { force: true });
  return `Uninstalled ${label}, the server is stopped.`;
}

async function status(label: string): Promise<string> {
  const pid = jobPid(label);
  const installed = existsSync(plistPath(label));
  const job =
    pid === null
      ? `${label}: ${installed ? 'installed but not loaded' : 'not installed'}`
      : `${label}: loaded, ${pid ? `running (pid ${pid})` : 'not running'}`;
  const port = docketPort();
  const server = `http://localhost:${port}: ${(await isUp(port)) ? 'answering' : 'not answering'}`;
  return `${job}\n${server}`;
}

async function stopJob(label: string, port: number): Promise<void> {
  bootout(label);
  await waitFor(async () => jobPid(label) === null && !(await isUp(port)));
}

// Only what the caller set explicitly: the job then follows the defaults, like the CLI.
function passedEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ['DOCKET_HOME', 'DOCKET_PORT']) {
    const value = process.env[name];
    if (value) env[name] = value;
  }
  return env;
}

async function waitFor(check: () => Promise<boolean>): Promise<boolean> {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await Bun.sleep(200);
  }
  return false;
}
