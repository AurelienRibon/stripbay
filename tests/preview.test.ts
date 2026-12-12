import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from './helpers';

const PREVIEW = join(import.meta.dir, '../scripts/preview.ts');

// The server of a home, in a process of its own: it keeps the database of the home open, listens, and names its pid
// at /api/health. A store nothing refers to is collected, and its database closed.
const SERVE = `
  import { openStore } from ${JSON.stringify(join(import.meta.dir, '../src/core/db.ts'))};
  const store = openStore(Bun.argv[2]);
  const health = () => Response.json({ ok: true, pid: process.pid, home: store.home });
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: health });
  console.log(server.port);
  await new Promise(() => {});
`;

const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

describe('stopping a preview', () => {
  test('stops its server, never the one of another preview that took its port and its pid since', async () => {
    const [mine, other] = [previewHome('a'), previewHome('b')];
    const server = await homeServer(other.home);
    writePreview(mine.home, server);
    writePreview(other.home, server);
    await stopPreview(mine.name);
    expect(await running(server)).toBe(true);
    await stopPreview(other.name);
    expect(await running(server)).toBe(false);
  });
});

interface Server {
  child: Bun.Subprocess<'ignore', 'pipe', 'inherit'>;
  port: number;
}

// The home of a preview is named after it, in /tmp.
function previewHome(suffix: string): { name: string; home: string } {
  const name = `test-${process.pid}-${suffix}`;
  const home = `/tmp/stripbay-preview-${name}`;
  mkdirSync(home, { recursive: true });
  closing.push(() => rmSync(home, { recursive: true, force: true }));
  return { name, home };
}

async function homeServer(home: string): Promise<Server> {
  const script = join(tempDir(), 'serve.ts');
  writeFileSync(script, SERVE);
  const child = Bun.spawn([process.execPath, script, home], { stdin: 'ignore', stdout: 'pipe', stderr: 'inherit' });
  closing.push(async () => {
    child.kill();
    await child.exited;
  });
  const { value } = await child.stdout.getReader().read();
  return { child, port: Number(new TextDecoder().decode(value)) };
}

// What the preview notes of the server it started.
function writePreview(home: string, server: Server): void {
  writeFileSync(join(home, 'preview.json'), JSON.stringify({ pid: server.child.pid, port: server.port }));
}

async function stopPreview(name: string): Promise<void> {
  const child = Bun.spawn([process.execPath, PREVIEW, name, '--stop'], { stdout: 'ignore', stderr: 'inherit' });
  expect(await child.exited).toBe(0);
}

// A killed server is gone within a few milliseconds.
async function running(server: Server): Promise<boolean> {
  return Promise.race([server.child.exited.then(() => false), Bun.sleep(300).then(() => true)]);
}
