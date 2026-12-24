import type { Subprocess } from 'bun';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StripbayError } from '../core/errors';
import { findBrowser, NO_APP_COPY } from './browser';

// One page of a headless browser started for the occasion with a throwaway profile, driven through the
// Chrome DevTools Protocol.
export interface HeadlessPage {
  send<M extends keyof CdpResults>(method: M, params?: object): Promise<CdpResults[M]>;
  nextEvent(method: string): Promise<void>;
  listen(method: string, listener: (params: unknown) => void): () => void; // every such event, until called back
  close(): Promise<void>; // kills the browser and removes its profile
}

// Results of the CDP commands stripbay uses.
export interface CdpResults {
  'Page.enable': object;
  'Page.addScriptToEvaluateOnNewDocument': { identifier: string };
  'Page.navigate': { frameId: string; errorText?: string };
  'Page.getLayoutMetrics': { cssContentSize: { width: number; height: number } };
  'Page.captureScreenshot': { data: string };
  'Emulation.setFocusEmulationEnabled': object;
  'Emulation.setDeviceMetricsOverride': object;
  'Emulation.setEmulatedMedia': object;
  'Fetch.enable': object;
  'Fetch.continueRequest': object;
  'Fetch.fulfillRequest': object;
  'Input.dispatchMouseEvent': object;
  'Input.dispatchKeyEvent': object;
  'Input.insertText': object;
  'Runtime.evaluate': {
    result: { value?: unknown };
    exceptionDetails?: { text: string; exception?: { description?: string } };
  };
}

export interface PageLoad {
  url: string;
  width: number;
  height: number;
  scale: number; // device pixels per CSS pixel
  dark: boolean; // prefers-color-scheme: dark
  waitMs: number; // after the load event, for the page to fetch its data and settle
}

// What runs in the browser, and the time it gets before the browser is killed.
export interface BrowserTask {
  label: string; // names the task in the error: "Screenshot timed out after 21s"
  budgetMs: number;
  flags?: string[]; // switches for the browser, after its own: the last of a switch given twice wins
  gpu?: boolean; // draws with the graphics card, for a page in WebGL. Without it, one has no WebGL at all
}

interface CdpMessage {
  id?: number;
  method?: string;
  params?: unknown; // of an event, checked by its listener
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
const FIRST_FRAMES_MS = 200; // right after the load, captures can show a stale surface or one not laid out yet

// Runs work on a page of a fresh browser. Hard timeout: a browser that hangs is killed and the task fails with one
// line.
export async function withHeadlessPage<T>(
  size: { width: number; height: number },
  task: BrowserTask,
  work: (page: HeadlessPage) => Promise<T>,
): Promise<T> {
  const binary = findBrowser();
  const page = await openHeadlessPage(binary, size, [...(task.gpu ? [] : ['--disable-gpu']), ...(task.flags ?? [])]);
  let timer: Timer | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timedOut(task, binary)), task.budgetMs);
  });
  try {
    return await Promise.race([work(page), timeout]);
  } finally {
    clearTimeout(timer);
    await page.close();
  }
}

// Opens the URL at the given size and color scheme, then leaves the page waitMs to settle (and the browser
// its first frames).
export async function loadPage(page: HeadlessPage, load: PageLoad): Promise<void> {
  await page.send('Page.enable');
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }); // a hidden page draws no frames
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: load.width,
    height: load.height,
    deviceScaleFactor: load.scale,
    mobile: false,
  });
  const scheme = load.dark ? 'dark' : 'light';
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  const loaded = page.nextEvent('Page.loadEventFired');
  const { errorText } = await page.send('Page.navigate', { url: load.url });
  if (errorText) throw new StripbayError('invalid', `Cannot load ${load.url}: ${errorText}`);
  await loaded;
  await Bun.sleep(Math.max(load.waitMs, FIRST_FRAMES_MS));
}

// Runs a script in the page and returns its value, awaited when it is a promise. Top-level await is allowed.
export async function evaluate(page: HeadlessPage, script: string): Promise<unknown> {
  const { result, exceptionDetails } = await page.send('Runtime.evaluate', {
    expression: script,
    awaitPromise: true,
    returnByValue: true,
    replMode: true,
  });
  if (exceptionDetails) {
    const reason = exceptionDetails.exception?.description ?? exceptionDetails.text;
    throw new StripbayError('invalid', `Script failed in the page: ${reason}`);
  }
  return result.value;
}

async function openHeadlessPage(
  binary: string,
  size: { width: number; height: number },
  flags: string[],
): Promise<HeadlessPage> {
  const profile = mkdtempSync(join(tmpdir(), 'stripbay-browser-'));
  const browser = Bun.spawn(browserCommand(binary, profile, size, flags), { stdout: 'ignore', stderr: 'ignore' });
  const close = () => stopBrowser(browser, profile);
  try {
    const socket = await connect(await pageSocketUrl(browser, profile));
    return cdpPage(socket, close);
  } catch (error) {
    await close();
    throw error;
  }
}

function browserCommand(
  binary: string,
  profile: string,
  size: { width: number; height: number },
  flags: string[],
): string[] {
  return [
    binary,
    '--headless',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    `--window-size=${size.width},${size.height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    '--mute-audio',
    NO_APP_COPY,
    ...flags,
    'about:blank',
  ];
}

function cdpPage(socket: WebSocket, closeBrowser: () => Promise<void>): HeadlessPage {
  const pending = new Map<number, Pending>();
  const waiters = new Map<string, () => void>();
  const listeners = new Set<{ method: string; listener: (params: unknown) => void }>();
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
    for (const { method, listener } of listeners) if (method === message.method) listener(message.params);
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
    listen(method, listener) {
      const entry = { method, listener };
      listeners.add(entry);
      return () => void listeners.delete(entry);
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

function timedOut(task: BrowserTask, binary: string): StripbayError {
  const seconds = Math.round(task.budgetMs / 1000);
  return new StripbayError('conflict', `${task.label} timed out after ${seconds}s, browser killed (${binary})`);
}
