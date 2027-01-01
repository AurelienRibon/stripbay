import { openStore } from '../../../src/core/db';
import { evaluate } from '../../../src/shot/page';
import { boxOf, pass, rowIn, type Rect, type Studio } from '../../readme/studio';
import { DESK, SIGN_OFF, type Desk } from '../desk';
import { CAPTIONS, LANDED, type Caption } from '../space/storm/beats';
import type { Slot, SpaceScene, SpaceTicket, TicketStatus } from '../space/types';

// The two ends of the main film, in three dimensions (film/space). At first about fifty sessions of Claude Code fly
// around a laptop, become the tickets of the demo and go into its screen, and the camera with them: the film goes on in
// the app from there. At the end it comes out of the laptop, on a desk in the morning sun.

export interface Space {
  ready(): Promise<void>; // the first picture of the film is up, with its caption
  storm(): Promise<void>;
  calm(): Promise<void>;
}

interface DemoTicket {
  id: string;
  app: string;
  appName: string;
  title: string;
  status: TicketStatus | 'backlog';
  color: string;
}

const SAMPLES = 96; // drawn for each picture
const CALM_S = 9;
const CALM_CAPTIONS: Caption[] = [
  { at: 0, html: 'I can keep up <b>again</b>' },
  { at: 5, html: SIGN_OFF },
];
const SHOWN: TicketStatus[] = ['doing', 'review', 'todo', 'doing', 'blocked', 'doing', 'review', 'todo'];

export async function openSpace(desk: Desk, home: string, app: string): Promise<Space> {
  const { studio } = desk;
  const { page } = studio;
  await evaluate(page, `await import('/desk/space.js')`);
  const scene = await sceneOf(studio, home, app);
  const size = { width: DESK.width * studio.scale, height: DESK.height * studio.scale };
  const canvas = `Object.assign(document.getElementById('space'), ${JSON.stringify(size)})`;
  await evaluate(page, `await window.__space.build(${canvas}, ${JSON.stringify(scene)})`);
  const play = async (world: 'storm' | 'calm', lasts: number, captions: Caption[]) => {
    await evaluate(page, playing(world, lasts));
    let at = 0;
    for (const caption of captions) {
      await pass(studio, (caption.at - at) * 1000);
      await desk.caption(caption.html);
      at = caption.at;
    }
    await pass(studio, (lasts - at) * 1000);
  };
  return {
    async ready() {
      await evaluate(page, `window.__space.draw('storm', 0, ${SAMPLES})`);
      await evaluate(page, `document.getElementById('space').hidden = false`);
      await desk.caption(CAPTIONS[0]?.html ?? null);
    },
    async storm() {
      await play('storm', LANDED, CAPTIONS.slice(1));
      await evaluate(page, `document.getElementById('space').hidden = true`);
    },
    async calm() {
      await evaluate(page, `await window.__space.showOnScreen(${JSON.stringify(await pictureOfDesk(studio))})`);
      await play('calm', CALM_S, CALM_CAPTIONS);
    },
  };
}

// Draws a scene on each frame, on the clock of the page.
function playing(world: 'storm' | 'calm', lasts: number): string {
  return `(() => {
    const start = performance.now();
    const draw = (now) => {
      const t = (now - start) / 1000;
      window.__space.draw('${world}', Math.min(t, ${lasts}), ${SAMPLES});
      if (t < ${lasts}) requestAnimationFrame(draw);
    };
    draw(start);
    document.getElementById('space').hidden = false;
  })()`;
}

async function sceneOf(studio: Studio, home: string, app: string): Promise<SpaceScene> {
  const tickets = shuffled(ticketsOf(home));
  const slots: Slot[] = [];
  const rows: Slot[] = [];
  for (const ticket of tickets) {
    const inList = ticket.app === app && ticket.status !== 'backlog';
    const slot = slotOf(
      await boxOf(studio, inList ? rowIn(ticket.status, ticket.id) : { css: '.sidebar a', text: ticket.appName }),
    );
    slots.push(slot);
    if (inList) rows.push(slot);
  }
  let noted = 0;
  const shown = tickets.map(({ id, title, color, status }): SpaceTicket => ({
    id,
    title: title.replaceAll('`', ''),
    color,
    status: status === 'backlog' ? (SHOWN[noted++ % SHOWN.length] ?? 'todo') : status,
  }));
  return { tickets: shown, slots, rows, app: await pictureOfDesk(studio) };
}

// All that is not closed in the demo: what the caption counts.
function ticketsOf(home: string): DemoTicket[] {
  return openStore(home)
    .db.query<DemoTicket, []>(
      `SELECT t.id, t.app, a.name AS appName, t.title, t.status, a.color FROM tickets t JOIN apps a ON a.key = t.app
       WHERE t.status IN ('backlog', 'todo', 'doing', 'blocked', 'review') ORDER BY t.id`,
    )
    .all();
}

// The apps mixed, in the same order on each shoot.
function shuffled(tickets: DemoTicket[]): DemoTicket[] {
  const step = 29; // shares no factor with their number, or some would be left out
  const mixed = tickets.flatMap((_, index) => tickets[(index * step) % tickets.length] ?? []);
  if (new Set(mixed).size !== tickets.length) throw new Error(`${tickets.length} tickets do not mix by ${step}`);
  return mixed;
}

function slotOf({ x, y, width, height }: Rect): Slot {
  return { x: x / DESK.width, y: y / DESK.height, width: width / DESK.width, height: height / DESK.height };
}

// The desk as the camera shows it, with no caption nor scene over it.
async function pictureOfDesk({ page }: Studio): Promise<string> {
  const over = `[document.getElementById('captions'), document.getElementById('space')]`;
  await evaluate(page, `for (const layer of ${over}) layer.style.visibility = 'hidden'`);
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
  await evaluate(page, `for (const layer of ${over}) layer.style.visibility = ''`);
  return `data:image/png;base64,${data}`;
}
