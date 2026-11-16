import { realpathSync } from 'node:fs';
import { sep } from 'node:path';
import { isAlive } from '../core/live';

const STOP_TIMEOUT_MS = 3000;
const POLL_MS = 100;

// Stops what still runs in the folder: the processes whose working directory is inside it, like a preview or
// a dev server an agent left behind. Returns the processes it asked to stop.
export async function stopProcessesIn(folder: string): Promise<number[]> {
  const pids = (await processesIn(folder)).filter((pid) => pid !== process.pid);
  for (const pid of pids) signal(pid);
  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (pids.some(isAlive) && Date.now() < deadline) await Bun.sleep(POLL_MS);
  return pids;
}

// The owner's processes whose working directory is the folder or inside it, as lsof lists them. None on a
// machine without lsof.
export async function processesIn(folder: string): Promise<number[]> {
  const inside = isInside(realPath(folder));
  const listed = await lsofWorkingDirectories();
  return [...listed].filter(([, cwd]) => inside(cwd)).map(([pid]) => pid);
}

// Whether a path is the folder or inside it.
export function isInside(folder: string): (path: string) => boolean {
  return (path) => path === folder || path.startsWith(`${folder}${sep}`);
}

// lsof -Fpn prints, for each process, "p<pid>" then "n<its working directory>".
async function lsofWorkingDirectories(): Promise<Map<number, string>> {
  const directories = new Map<number, string>();
  let output = '';
  try {
    const child = Bun.spawn(['lsof', '-a', '-d', 'cwd', '-Fpn'], { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' });
    output = await new Response(child.stdout).text(); // its exit code says nothing: it fails on any process it cannot read
  } catch {
    return directories;
  }
  let pid = 0;
  for (const line of output.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid) directories.set(pid, line.slice(1));
  }
  return directories;
}

function signal(pid: number): void {
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // gone meanwhile
  }
}

function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
