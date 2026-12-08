import type { Subprocess } from 'bun';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StripbayError } from '../core/errors';

// One page of a headless browser started for the occasion with a throwaway profile, driven through the
// Chrome DevTools Protocol.
export interface HeadlessPage {
  send<M extends keyof CdpResults>(method: M, params?: object): Promise<CdpResults[M]>;
  nextEvent(method: string): Promise<void>;
  close(): Promise<void>; // kills the browser and removes its profile
}

// Results of the CDP commands stripbay uses.
export interface CdpResults {
  'Page.enable': object;
  'Page.navigate': { frameId: string; errorText?: string };
  'Page.getLayoutMetrics': { cssContentSize: { width: number; height: number } };
  'Page.captureScreenshot': { data: string };
  'Emulation.setDeviceMetricsOverride': object;
  'Emulation.setEmulatedMedia': object;
}

interface CdpMessage {
  id?: number;
  method?: string;
  result: never; // typed by the caller of send, see CdpResults
  error?: { message: string };
}

interface DevToolsTarget {
  type: string;
  webSocketDebuggerUrl: string;
}

interface Pending {
  resolve: (result: never) => void;
  reject: (error: Error) => void;
}

const STARTUP_TIMEOUT_MS = 10_000;
const EXIT_TIMEOUT_MS = 2000;

export async function openHeadlessPage(binary: string, size: { width: number; height: number }): Promise<HeadlessPage> {
  const profile = mkdtempSync(join(tmpdir(), 'stripbay-browser-'));
  const browser = Bun.spawn(browserCommand(binary, profile, size), { stdout: 'ignore', stderr: 'ignore' });
  const close = () => stopBrowser(browser, profile);
  try {
    const socket = await connect(await pageSocketUrl(browser, profile));
    return cdpPage(socket, close);
  } catch (error) {
    await close();
    throw error;
  }
}

function browserCommand(binary: string, profile: string, size: { width: number; height: number }): string[] {
  return [
    binary,
    '--headless',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    `--window-size=${size.width},${size.height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-extensions',
    '--hide-scrollbars',
    '--mute-audio',
    'about:blank',
  ];
}

function cdpPage(socket: WebSocket, closeBrowser: () => Promise<void>): HeadlessPage {
  const pending = new Map<number, Pending>();
  const waiters = new Map<string, () => void>();
  let lastId = 0;
  socket.addEventListener('message', (event) => {
    const message: CdpMessage = JSON.parse(String(event.data));
    const call = message.id === undefined ? undefined : pending.get(message.id);
    if (call && message.id !== undefined) {
      pending.delete(message.id);
      if (message.error) call.reject(new StripbayError('conflict', `Browser error: ${message.error.message}`));
      else call.resolve(message.result);
    }
    if (message.method) waiters.get(message.method)?.();
  });
  socket.addEventListener('close', () => {
    for (const call of pending.values())
      call.reject(new StripbayError('conflict', 'The browser closed the connection'));
    pending.clear();
  });
  return {
    send(method, params = {}) {
      const id = ++lastId;
      socket.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    nextEvent(method) {
      return new Promise((resolve) => waiters.set(method, resolve));
    },
    async close() {
      socket.close();
      await closeBrowser();
    },
  };
}

// The browser writes its debugging port to DevToolsActivePort in the profile, then lists its targets over HTTP.
async function pageSocketUrl(browser: Subprocess, profile: string): Promise<string> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (browser.exitCode !== null) throw new StripbayError('conflict', 'The browser exited before it was ready');
    const port = readActivePort(profile);
    const url = port && (await firstPageSocket(port));
    if (url) return url;
    await Bun.sleep(50);
  }
  throw new StripbayError('conflict', 'The browser did not start in time');
}

function readActivePort(profile: string): string | null {
  try {
    return readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]?.trim() || null;
  } catch {
    return null;
  }
}

async function firstPageSocket(port: string): Promise<string | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets: DevToolsTarget[] = JSON.parse(await response.text());
    return targets.find((target) => target.type === 'page')?.webSocketDebuggerUrl ?? null;
  } catch {
    return null;
  }
}

function connect(url: string): Promise<WebSocket> {
  const socket = new WebSocket(url);
  return new Promise((resolve, reject) => {
    socket.addEventListener('open', () => resolve(socket));
    socket.addEventListener('error', () => reject(new StripbayError('conflict', 'Cannot connect to the browser')));
  });
}

async function stopBrowser(browser: Subprocess, profile: string): Promise<void> {
  browser.kill();
  let timer: Timer | undefined;
  const timedOut = new Promise<false>((resolve) => (timer = setTimeout(() => resolve(false), EXIT_TIMEOUT_MS)));
  const exited = await Promise.race([browser.exited.then(() => true), timedOut]);
  clearTimeout(timer); // or the process waits for it, long after the shot is saved
  if (!exited) {
    browser.kill('SIGKILL');
    await browser.exited;
  }
  rmSync(profile, { recursive: true, force: true });
}
