import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { ROOT } from '../../src/server/spawn';
import { evaluate, loadPage, withHeadlessPage, type HeadlessPage } from '../../src/shot/page';
import { boxOf, hover, pass, type Point, type Rect, type Studio, type Target } from '../readme/studio';
import { PAGE_CLOCK, REAL_CLOCK } from './clock';
import { roll } from './reel';

// What the launch films share, so that they look alike: each is shot on a desk (desk/page.html), with the window of
// Stripbay on it, sidebar and all. The camera starts on the whole desk, goes close to what matters, and comes back.
// Captions tell the story to those who watch without sound, and what the owner dictates shows word by word.
//
// The app in the window is the real one, on demo data. The gestures of readme/studio.ts work on it as on a page of its
// own (click, type, scroll, waitFor...), in the pixels of the desk at rest, wherever the camera looks.

export interface Desk {
  studio: Studio;
  // Goes close to these, all in the picture, over the caption. `most`: the closest it may go. It takes `ms`, and the
  // scene waits for it, but with `wait: false`.
  zoomOn(targets: Target | Rect | (Target | Rect)[], options?: Zoom): Promise<void>;
  zoomOut(options?: Pick<Zoom, 'ms' | 'wait'>): Promise<void>;
  // One short line at the foot of the picture, `<b>` around the word to stress. Null: none.
  caption(html: string | null): Promise<void>;
  // The owner says it out loud, into the microphone at `from`: the words show as they come, and the app hears them.
  // Waits until all is said.
  speak(html: string, from: string, msPerWord?: number): Promise<void>;
  signOff(): Promise<void>; // the end of a launch film: the whole desk again, and what Stripbay is
  inApp(script: string): Promise<unknown>; // runs in the page of the app, to set a scene
}

// The corner of the desk the camera shows first, and how close it is.
interface View extends Point {
  zoom: number;
}

const REST: View = { x: 0, y: 0, zoom: 1 };

interface Zoom {
  ms?: number;
  most?: number;
  margin?: number; // left around the targets, in pixels of the desk
  wait?: boolean;
}

export interface LaunchFilm {
  opensOn: string; // the page of the app it starts on
  gpu?: boolean; // for one that draws in three dimensions (film/space)
  appScale?: number; // under 1, the window holds more of the app, smaller: a long list. 1 when not given
  // What is done before the film starts, in real time.
  prepare?(desk: Desk): Promise<void>;
  scene(desk: Desk): Promise<void>;
}

export interface Print {
  url: string; // the server of the demo
  out: string; // the MP4
  draft: boolean; // smaller and at half the pace, to look at a scene sooner
}

export const DESK = { width: 1280, height: 720 };
const CAPTION_ROOM = 120; // at the foot of the picture, under what the camera looks at
const FPS = 60;
const FINAL = { every: 1, scale: 3 }; // drawn at 3840 x 2160, for a film of 1920 x 1080 with finer text
const DRAFT = { every: 2, scale: 3 / 4 };
const OUT_SIZE = { width: 1920, height: 1080 };
const ZOOM_MS = 1000;
const CLOSEST = 2.4;
const MARGIN = 28;
const SPEECH_MS_PER_WORD = 190; // someone who talks fast
export const SIGN_OFF = '<b>Stripbay</b> is free and open source';
const SIGN_OFF_MS = 2000;
const CAPTION_IN_MS = 1200; // more than a caption takes to come in
const SETTLE_MS = 2500;
const BUDGET_MS = 60 * 60_000;
const BROWSER_BARS = 240; // as in readme/studio.ts
const DESK_FILES = join(ROOT, 'scripts/film/desk');
const SPACE = join(ROOT, 'scripts/film/space/page.ts'); // built as the page asks for it
const UNDER_THE_DESK = { x: DESK.width * 0.62, y: DESK.height + 40 }; // where the pointer comes from
// The browser underlines in red the words its dictionary lacks: not in a film.
const NO_SPELLCHECK = `for (const field of document.querySelectorAll('textarea')) field.spellcheck = false`;
// Left out of the app: the usage of Claude, cut by the foot of the window, and the chat button, over the rows.
const UNCROWDED_CSS = '.sidebar .usage, .dock { display: none !important }';
const UNCROWDED = `document.head.insertAdjacentHTML('beforeend', '<style>${UNCROWDED_CSS}</style>')`;

const PausedRequest = z.object({ requestId: z.string(), request: z.object({ url: z.string() }) });
const PointSchema = z.object({ x: z.number(), y: z.number() });

// Shoots the film and returns its length in seconds.
export function shootLaunchFilm(film: LaunchFilm, { url, out, draft }: Print): Promise<number> {
  const { every, scale } = draft ? DRAFT : FINAL;
  // At the scale of the film from its start: Chrome hovers again what is under a resting mouse when the page changes, and
  // looks for it at the scale it started with.
  const flags = [`--force-device-scale-factor=${scale}`, `--window-size=${DESK.width},${DESK.height + BROWSER_BARS}`];
  return withHeadlessPage(DESK, { label: 'Launch film', budgetMs: BUDGET_MS, flags, gpu: film.gpu }, async (page) => {
    const desk = await openDesk(page, url, film, scale);
    await film.prepare?.(desk);
    await Bun.sleep(CAPTION_IN_MS); // the first frame is the poster of the film: its caption is there
    const beforeFrame = () => followCamera(desk.studio);
    return roll(desk.studio, { fps: FPS, every, size: OUT_SIZE, out, beforeFrame }, () => film.scene(desk));
  });
}

async function openDesk(page: HeadlessPage, url: string, film: LaunchFilm, scale: number): Promise<Desk> {
  const { opensOn, appScale = 1 } = film;
  await serveDesk(page);
  for (const source of [PAGE_CLOCK, readFileSync(join(DESK_FILES, 'microphone.js'), 'utf8')])
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source });
  await turnOnDictation(url);
  await loadPage(page, { url: `${url}/desk/page.html`, ...DESK, scale, dark: false, waitMs: 0 });
  await evaluate(page, `await window.__studio.open(${JSON.stringify(opensOn)}, ${appScale})`);
  await Bun.sleep(SETTLE_MS);
  const desk = deskOf({
    page,
    base: url,
    view: DESK,
    scale,
    pointer: UNDER_THE_DESK,
    clock: REAL_CLOCK,
    lens: async ({ x, y }) => PointSchema.parse(await evaluate(page, `window.__studio.place(${x}, ${y})`)),
  });
  await desk.inApp(NO_SPELLCHECK);
  await desk.inApp(UNCROWDED);
  await hover(desk.studio); // the pointer goes where it waits
  return desk;
}

function deskOf(studio: Studio): Desk {
  const { page } = studio;
  const look = async (to: View, { ms = ZOOM_MS, wait = true }: Zoom) => {
    await evaluate(page, `window.__studio.look(${JSON.stringify(to)}, ${ms})`);
    if (wait) await pass(studio, ms);
  };
  const caption = async (html: string | null) => {
    await evaluate(page, `window.__studio.caption(${JSON.stringify(html)})`);
  };
  return {
    studio,
    async zoomOn(targets, zoom = {}) {
      const boxes = await Promise.all(
        [targets].flat().map((target) => (isRect(target) ? target : boxOf(studio, target))),
      );
      await look(viewOf(boxes, zoom), zoom);
    },
    zoomOut: (zoom = {}) => look(REST, zoom),
    caption,
    async speak(html, from, msPerWord = SPEECH_MS_PER_WORD) {
      const said = await evaluate(
        page,
        `window.__studio.speak(${JSON.stringify(html)}, ${JSON.stringify(from)}, ${msPerWord})`,
      );
      await pass(studio, z.number().parse(said));
    },
    async signOff() {
      await caption(SIGN_OFF);
      await look(REST, {});
      await pass(studio, SIGN_OFF_MS);
    },
    inApp: (script) => evaluate(page, `document.getElementById('app').contentWindow.eval(${JSON.stringify(script)})`),
  };
}

// The boxes in the middle of the picture over the caption, as big as they fit, and never past the edge of the desk.
function viewOf(boxes: Rect[], { most = CLOSEST, margin = MARGIN }: Zoom): View {
  const left = Math.min(...boxes.map((box) => box.x)) - margin;
  const top = Math.min(...boxes.map((box) => box.y)) - margin;
  const right = Math.max(...boxes.map((box) => box.x + box.width)) + margin;
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + margin;
  const room = DESK.height - CAPTION_ROOM;
  const zoom = Math.max(1, Math.min(most, DESK.width / (right - left), room / (bottom - top)));
  return {
    zoom,
    x: clamp((left + right - DESK.width / zoom) / 2, DESK.width - DESK.width / zoom),
    y: clamp((top + bottom - room / zoom) / 2, DESK.height - DESK.height / zoom),
  };
}

// What is under the pointer changes as the camera moves.
async function followCamera(studio: Studio): Promise<void> {
  if ((await evaluate(studio.page, 'window.__studio.isLooking()')) === true) await hover(studio);
}

// The files of the desk come from the address of the app, so that the desk reaches into the page of the app.
async function serveDesk(page: HeadlessPage): Promise<void> {
  page.listen('Fetch.requestPaused', (params) => {
    const { requestId, request } = PausedRequest.parse(params);
    void deskFile(new URL(request.url).pathname.replace('/desk/', '')).then(({ type, content }) => {
      const responseHeaders = [{ name: 'content-type', value: type }];
      const body = Buffer.from(content).toString('base64');
      return page.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders, body });
    });
  });
  await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/desk/*' }] });
}

async function deskFile(file: string): Promise<{ type: string; content: Uint8Array }> {
  if (file === 'space.js') {
    const { outputs } = await Bun.build({ entrypoints: [SPACE], target: 'browser' });
    const script = outputs[0];
    if (!script) throw new Error('The scenes in space were not built');
    return { type: 'text/javascript', content: new Uint8Array(await script.arrayBuffer()) };
  }
  const path = file.startsWith('fonts/') ? join(ROOT, 'site', file) : join(DESK_FILES, file);
  return { type: Bun.file(path).type, content: readFileSync(path) };
}

// The microphone shows once a voice model has its key. This one opens nothing: no recording leaves the page.
async function turnOnDictation(url: string): Promise<void> {
  const response = await fetch(`${url}/api/settings/voice`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ apiKeys: { mistral: 'demo-key-of-the-launch-films' } }),
  });
  if (!response.ok) throw new Error(`Could not turn dictation on: ${await response.text()}`);
}

function isRect(target: Target | Rect): target is Rect {
  return typeof target === 'object' && 'width' in target;
}

function clamp(value: number, most: number): number {
  return Math.min(Math.max(0, value), most);
}
