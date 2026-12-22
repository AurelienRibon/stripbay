import { openStore } from '../../../src/core/db';
import { evaluate } from '../../../src/shot/page';
import { boxOf, pass, rowIn, type Rect, type Studio } from '../../readme/studio';
import { DESK, SIGN_OFF, type Desk } from '../desk';
import { CAPTIONS, LANDED } from '../opening/beats';
import type { OpeningScene, OpeningTicket, Slot, TicketStatus } from '../opening/types';

// The two ends of the main film, in three dimensions (film/opening): about fifty sessions of Claude Code fly around a
// laptop, become the tickets of the demo and go into its screen, and the camera with them. The film goes on in the app
// from there, and comes out of the laptop at its end.

export interface Opening {
  ready(): Promise<void>; // its first picture is up, with its caption
  play(desk: Desk): Promise<void>;
  comeOut(desk: Desk): Promise<void>; // the end of the film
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
const COMES_OUT_S = 4;
const SHOWN: TicketStatus[] = ['doing', 'review', 'todo', 'doing', 'blocked', 'doing', 'review', 'todo'];

export async function openOpening(desk: Desk, home: string, app: string): Promise<Opening> {
  const { studio } = desk;
  const { page } = studio;
  await evaluate(page, `await import('/desk/opening.js')`);
  const scene = await sceneOf(studio, home, app);
  const canvas = `document.getElementById('space')`;
  const size = `Object.assign(${canvas}, { width: ${DESK.width * studio.scale}, height: ${DESK.height * studio.scale} })`;
  await evaluate(page, `await window.__opening.build(${size}, ${JSON.stringify(scene)})`);
  return {
    async ready() {
      await evaluate(page, `window.__opening.open(0, ${SAMPLES}); ${canvas}.hidden = false`);
      await desk.caption(CAPTIONS[0]?.html ?? null);
    },
    async play() {
      await evaluate(page, play('open', LANDED, true));
      let at = 0;
      for (const caption of CAPTIONS.slice(1)) {
        await pass(studio, (caption.at - at) * 1000);
        await desk.caption(caption.html);
        at = caption.at;
      }
      await pass(studio, (LANDED - at) * 1000 + 50);
    },
    async comeOut() {
      await evaluate(page, `await window.__opening.showOnScreen(${JSON.stringify(await pictureOfDesk(studio))})`);
      await desk.caption(SIGN_OFF);
      await evaluate(page, play('close', COMES_OUT_S, false));
      await pass(studio, COMES_OUT_S * 1000);
    },
  };
}

// Draws one end of the film on each frame, on the clock of the page, then takes the canvas away or leaves it.
function play(end: 'open' | 'close', lasts: number, leaves: boolean): string {
  return `(() => {
    const canvas = document.getElementById('space');
    const start = performance.now();
    const draw = (now) => {
      const t = (now - start) / 1000;
      canvas.hidden = ${leaves} && t >= ${lasts};
      if (t < ${lasts}) window.__opening.${end}(t, ${SAMPLES});
      if (t < ${lasts}) requestAnimationFrame(draw);
    };
    draw(start);
  })()`;
}

async function sceneOf(studio: Studio, home: string, app: string): Promise<OpeningScene> {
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
  const shown = tickets.map(({ id, title, color, status }): OpeningTicket => ({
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

// The desk as the camera shows it, with no caption nor opening over it.
async function pictureOfDesk({ page }: Studio): Promise<string> {
  const over = `[document.getElementById('captions'), document.getElementById('space')]`;
  await evaluate(page, `for (const layer of ${over}) layer.style.visibility = 'hidden'`);
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
  await evaluate(page, `for (const layer of ${over}) layer.style.visibility = ''`);
  return `data:image/png;base64,${data}`;
}
