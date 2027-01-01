import { shellWord } from '../../../src/cli/args';
import { evaluate } from '../../../src/shot/page';
import type { LaunchFilmOf } from '../../launch-films';
import { boxOf, click, glide, pass, rowIn, type Rect, type Studio, type Target } from '../../readme/studio';
import type { Desk } from '../desk';
import { openStage, type Stage } from '../stage';
import { openAgentCli, type AgentCli } from './agents-cli';
import { openTerminal, TERMINAL, type Terminal } from './agents-terminal';
import {
  APP,
  BINDER,
  CROP,
  folderOf,
  HOLO,
  listenOn,
  PRICE,
  setTheTickets,
  STORY,
  type NewTicket,
} from './agents-tickets';

// Stripbay is made for agents first. The owner asks one thing to Claude in a terminal, and the agent does the rest with
// the `stripbay` command: it takes a ticket, adds two, launches agents on them, and writes to the agent of another one.
// Each command runs for real on the demo as it shows, and the app beside the terminal answers it. The owner only
// approves the work.

const ASKED = `take ${BINDER} and split the work`;
const QUESTION = 'Can your glare fix do nine cards?';

const CAPTIONS = {
  opening: 'My <b>agents</b> use Stripbay by themselves',
  asks: 'I ask Claude in my terminal',
  claims: 'It <b>takes</b> the ticket',
  adds: 'It <b>adds</b> two tickets',
  launches: 'It <b>launches</b> Opus 5.6 on both',
  writes: 'It <b>writes</b> to another agent',
  works: 'Each ticket has its <b>agent</b>',
  approves: 'I <b>approve</b> the work',
};

const READ_MS = 450; // a command, before it runs
const READ_AGAIN_MS = 250; // one that repeats the one before
const REWRITE_MS = 650; // for the model of Stripbay to read a new ticket
const ANSWER_POLL_MS = 60; // in real time, between two frames of the film
const ANSWER_TIMEOUT_MS = 90_000; // a final render takes 15 s for a row to glide
const STATUS_WIDTH = 50; // of the icons before the title of a row
const ASIDE = { x: 1000, y: 560 }; // under the list, over nothing
// The one of Approve would flash for the time of the click, cut by the side of the picture.
const NO_TOOLTIP = `document.head.insertAdjacentHTML('beforeend', '<style>.tooltip { display: none !important }</style>')`;

export const agents: LaunchFilmOf = async (url, home) => {
  const stage = openStage(home, url, STORY);
  await stage.setTheScene();
  await setTheTickets(home, url);
  const cli = openAgentCli({ home, url, cwd: folderOf(home) });
  return {
    opensOn: `/a/${APP}`,
    async prepare(desk) {
      await desk.inApp(NO_TOOLTIP);
      await desk.caption(CAPTIONS.opening);
    },
    async scene(desk) {
      try {
        const terminal = await openTerminal(desk);
        await ownerAsks(desk, terminal);
        await agentWorks(desk, terminal, { cli, stage, home });
        await ownerApproves(desk, stage);
        await desk.signOff();
      } finally {
        cli.close();
      }
    },
  };
};

// The terminal comes over the window, and the camera holds it and the list side by side.
async function ownerAsks(desk: Desk, terminal: Terminal): Promise<void> {
  const { studio } = desk;
  await pass(studio, 1000);
  await terminal.enter();
  await pass(studio, 250);
  await desk.caption(CAPTIONS.asks);
  await desk.zoomOn([await startOfTheList(studio), TERMINAL], { margin: 12 });
  await pass(studio, 250);
  await terminal.ask(ASKED);
  await pass(studio, 350);
}

// Who plays the commands: the real `stripbay`, on the demo at `home`, and the stage for the model.
interface Play {
  cli: AgentCli;
  stage: Stage;
  home: string;
}

async function agentWorks(desk: Desk, terminal: Terminal, { cli, stage, home }: Play): Promise<void> {
  const { studio } = desk;
  const run = commandsIn(terminal, studio, cli);
  const add = async ({ id, title }: NewTicket, readMs: number) => {
    stage.hold('rewrite');
    await run(['add', title], rowIn('todo', id), readMs);
    await pass(studio, REWRITE_MS);
    stage.release('rewrite');
  };
  const launch = async ({ id }: NewTicket, readMs: number) => {
    await run(['launch', id, '--model', 'opus'], rowIn('doing', id), readMs);
    listenOn(home, id);
  };

  await desk.caption(CAPTIONS.claims);
  await run(['claim', BINDER], rowIn('doing', BINDER), READ_MS);
  await pass(studio, 850);

  await desk.caption(CAPTIONS.adds);
  await add(CROP, READ_MS);
  await pass(studio, 250);
  await add(PRICE, READ_AGAIN_MS);
  await pass(studio, 150);

  await desk.caption(CAPTIONS.launches);
  await launch(CROP, READ_MS);
  await pass(studio, 450);
  await launch(PRICE, READ_AGAIN_MS);
  await pass(studio, 1000); // all is still for a moment: a picture of the film for its post

  await desk.caption(CAPTIONS.writes);
  await run(['comment', HOLO, QUESTION, '--wake'], rowIn('doing', HOLO), READ_MS);
  await pass(studio, 1500);

  await desk.caption(CAPTIONS.works);
  await desk.zoomOut();
  await pass(studio, 100);
  await terminal.leave();
}

// The first agent launched hands its ticket over, and the owner approves it from the list: Stripbay merges its pull
// request, and the camera steps back as the ticket goes down to Closed.
async function ownerApproves(desk: Desk, stage: Stage): Promise<void> {
  const { studio } = desk;
  await pass(studio, 100);
  stage.nameSession(CROP.id);
  await stage.openPr(CROP.id);
  stage.handOver(CROP.id);
  await appAnswers(studio, rowIn('review', CROP.id));
  await pass(studio, 250);
  await desk.caption(CAPTIONS.approves);
  await desk.zoomOn(await endOfTheRow(studio, CROP.id), { margin: 12 });
  await pass(studio, 300);
  await click(studio, approveButton(CROP.id));
  await desk.zoomOut({ ms: 900 });
  await appAnswers(studio, rowIn('closed', CROP.id));
  await glide(studio, ASIDE);
}

// A command shows in the terminal, runs on the demo while the film holds still, and what it printed comes with what it
// changed in the app.
function commandsIn(terminal: Terminal, studio: Studio, cli: AgentCli) {
  return async (args: string[], changed: string, readMs: number) => {
    await terminal.call(['stripbay', ...args].map(shellWord).join(' '));
    await pass(studio, readMs);
    await terminal.answer(shortened(await cli.run(args)));
    await appAnswers(studio, changed);
  };
}

// As Claude Code shows it: the first line, and how many more there are. The links to the page of the ticket are left
// out, on the port of the demo.
function shortened(printed: string): string {
  const [first = '', ...more] = printed
    .trimEnd()
    .replace(/ http:\S+/g, '')
    .split('\n');
  return more.length ? `${first}\n… +${more.length} lines` : first;
}

// Until the row is there: the server takes a moment to tell the page what changed, in real time, then the row glides to
// its place, in the time of the film. It moves by a frame at a time meanwhile, slowly enough for its length not to
// depend on how fast it is rendered.
async function appAnswers(studio: Studio, row: string): Promise<void> {
  const shows = `window.__studio.box(${JSON.stringify(row)}, '') !== null`;
  const deadline = performance.now() + ANSWER_TIMEOUT_MS;
  while ((await evaluate(studio.page, shows)) !== true) {
    if (performance.now() > deadline) throw new Error(`${row} did not show`);
    await Bun.sleep(ANSWER_POLL_MS);
    await pass(studio, 1000 / 60);
  }
}

// The left of the list, from its first title to its last ticket: what each command changes.
async function startOfTheList(studio: Studio): Promise<Rect> {
  return { ...(await boxOf(studio, 'section[data-group="review"]')), width: 100 };
}

// From the title of the ticket in review to the end of its row: Approve is in it.
async function endOfTheRow(studio: Studio, ticketId: string): Promise<Rect> {
  const row = await boxOf(studio, 'section[data-group="review"]');
  const { x } = await boxOf(studio, rowIn('review', ticketId));
  const start = x - STATUS_WIDTH;
  return { ...row, x: start, width: row.x + row.width - start };
}

function approveButton(ticketId: string): Target {
  return { css: `section[data-group="review"] .row:has(a[href="/t/${ticketId}"]) button`, text: 'Approve' };
}
