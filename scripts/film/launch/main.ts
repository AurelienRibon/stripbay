import { join } from 'node:path';
import { z } from 'zod';
import type { LaunchFilmOf } from '../../launch-films';
import {
  boxOf,
  click,
  glide,
  pass,
  rowIn,
  scroll,
  type,
  waitFor,
  waitForGone,
  type Point,
  type Rect,
  type Studio,
} from '../../readme/studio';
import type { Desk } from '../desk';
import { openStage, type Entry, type Stage } from '../stage';
import { agentOn, type TicketAgent } from './main-agent';
import { openOpening, type Opening } from './main-opening';
import { renderTrash } from './main-screenshot';
import { ANSWER, BUILT, CHECKED, FOUND, QUESTION, SAID, STORY, TITLE } from './main-story';
import { noteTasks } from './main-tasks';

// The full tour, for someone who never heard of Stripbay: about fifty sessions of Claude Code become tickets around a
// laptop (main-opening.ts), then in the app, a ticket said out loud, an agent on it, its question, its work handed over,
// and the merge.

const APP_SCALE = 0.75; // the whole list of the app in the window, down to Closed
const BAR = '.quick-add';
const MICROPHONE = '.quick-add .dictate';
const OFF_THE_DESK = { x: 800, y: 770 }; // where the pointer waits, under the picture
const WRITTEN_DOWN_MS = 700; // the time of a transcription (desk/microphone.js)
const UNFOLDED_MS = 550; // an entry of a timeline takes its room (web/src/ticket/fold.ts)
const FOOT = 620; // of the window, on the desk
const COLUMN = '.page .main'; // of the page of a ticket: its header, its timeline
const ASKED = '.timeline .entry.kind-question.framed';
const ANSWER_BUTTON = { css: `${ASKED} button`, text: 'Answer' };
const HANDED_OVER = '.timeline .entry.kind-summary.framed';

// What the scene plays with, beside the desk.
interface Players {
  stage: Stage;
  home: string;
  screenshot: string; // of the summary
}

export const main: LaunchFilmOf = async (url, home) => {
  const stage = openStage(home, url, STORY);
  await letStripbayMerge(url);
  await stage.setTheScene();
  noteTasks(home);
  const screenshot = await renderTrash(join(home, 'film-assets'));
  stage.hold('rewrite');
  stage.hold('launch');
  let opening: Opening;
  return {
    opensOn: `/a/${STORY.app}`,
    gpu: true,
    appScale: APP_SCALE,
    async prepare(desk) {
      opening = await openOpening(desk, home, STORY.app);
      await opening.ready();
    },
    async scene(desk) {
      await opening.play(desk);
      await tour(desk, { stage, home, screenshot });
      await opening.comeOut(desk);
    },
  };
};

async function tour(desk: Desk, players: Players): Promise<void> {
  await pass(desk.studio, 300);
  await dictate(desk);
  const id = await startAgent(desk, players.stage);
  const agent = await intoDoing(desk, players, id);
  await openTicket(desk, id);
  await work(desk, players.stage, id);
  await question(desk, agent);
  await handOver(desk, players, agent, id);
  await approve(desk, players.stage, id);
}

// The pointer leaves the microphone while the owner talks, and comes back to stop it: the text lands in the bar.
async function dictate(desk: Desk): Promise<void> {
  const { studio } = desk;
  const bar = await boxOf(studio, BAR);
  await desk.zoomOn({ ...bar, height: 250 }, { wait: false });
  await turnCaption(desk, 'I <b>dictate</b> the next one');
  await click(studio, MICROPHONE);
  await glide(studio, await besideTheName(studio));
  await desk.speak(SAID, 165);
  await click(studio, MICROPHONE);
  await pass(studio, WRITTEN_DOWN_MS + 300);
}

// The camera goes to the end of the bar and the room under it, where the card of the agents opens.
async function startAgent(desk: Desk, stage: Stage): Promise<string> {
  const { studio } = desk;
  const bar = await boxOf(studio, BAR);
  const card = { x: bar.x + bar.width - 440, y: bar.y, width: 440, height: 205 };
  await desk.zoomOn(card, { wait: false });
  await turnCaption(desk, 'I pick <b>Opus 5.6</b> for it');
  await click(studio, { css: '.quick-add .controls button', text: 'No agent' });
  await pass(studio, 400);
  await click(studio, { css: '.presets .preset', text: 'Opus High' });
  await pass(studio, 350);
  await click(studio, { css: '.quick-add button[type="submit"]', text: 'Start' });
  return stage.newTicket();
}

// The ticket gets its title in Todo and goes to Doing, in one picture.
async function intoDoing(desk: Desk, { stage, home }: Players, id: string): Promise<TicketAgent> {
  const { studio } = desk;
  await waitFor(studio, rowIn('todo', id));
  await desk.zoomOn(await workToDo(studio), { wait: false });
  await desk.caption('It gets a <b>clear title</b>');
  await glide(studio, OFF_THE_DESK);
  await pass(studio, 300);
  stage.release('rewrite');
  await waitFor(studio, { css: rowIn('todo', id), text: TITLE });
  await pass(studio, 1000);
  await desk.caption('An <b>agent</b> takes it');
  stage.release('launch');
  await waitFor(studio, rowIn('doing', id));
  stage.nameSession(id);
  const agent = agentOn(home, id, Date.now() - (await timeInApp(desk)));
  await pass(studio, 900);
  return agent;
}

// Its page, scrolled to its end as the camera goes to its agent: it follows what comes in from there.
async function openTicket(desk: Desk, id: string): Promise<void> {
  const { studio } = desk;
  await click(studio, rowIn('doing', id));
  await desk.caption('<b>Opus 5.6</b> works on it');
  await desk.zoomOut({ ms: 700, wait: false });
  await waitFor(studio, '.timeline .divider');
  await glide(studio, await besideColumn(studio));
  await pass(studio, 400);
  await desk.zoomOn('.side .session .who', { wait: false });
  await scrollToEnd(desk, 900);
  await pass(studio, 1100);
}

async function work(desk: Desk, stage: Stage, id: string): Promise<void> {
  const { studio } = desk;
  await scrollToEnd(desk, 300);
  await desk.zoomOn(await endOfColumn(studio), { wait: false });
  await turnCaption(desk, 'It writes down <b>what it finds</b>');
  await log(studio, stage, id, FOUND);
  await pass(studio, 1200);
  await log(studio, stage, id, BUILT);
  await pass(studio, 1200);
}

async function question(desk: Desk, agent: TicketAgent): Promise<void> {
  const { studio } = desk;
  agent.ask(QUESTION);
  await waitFor(studio, { css: ASKED, text: QUESTION });
  await desk.caption('It has a <b>question</b> for me');
  await pass(studio, 1500);
  await click(studio, `${ASKED} textarea`);
  await type(studio, ANSWER, 55);
  await glide(studio, await aboveAnswer(studio));
  await click(studio, ANSWER_BUTTON);
  await desk.caption('I answer, it <b>goes on</b>');
  await glide(studio, await besideColumn(studio));
  agent.takeBack();
  await pass(studio, 1000);
}

async function handOver(desk: Desk, players: Players, agent: TicketAgent, id: string): Promise<void> {
  const { studio } = desk;
  const { stage, screenshot } = players;
  const summary = STORY.delivery?.summary;
  if (!summary) throw new Error('The agent of the main film hands nothing over');
  await log(studio, stage, id, CHECKED);
  await stage.openPr(id);
  await pass(studio, 1200);
  agent.handOver({ ...summary, screenshot });
  await waitFor(studio, { css: HANDED_OVER, text: summary.title });
  await desk.caption('It hands over a <b>pull request</b>');
  await pass(studio, UNFOLDED_MS);
  await desk.zoomOn(`${HANDED_OVER} > .content`, { margin: 16 });
  await pass(studio, 1600);
}

// Back on the list by itself, the ticket waits for its CI in Merging, under Blocked, and goes to Closed.
async function approve(desk: Desk, stage: Stage, id: string): Promise<void> {
  const { studio } = desk;
  await click(studio, { css: `${HANDED_OVER} button`, text: 'Approve & merge' });
  await desk.caption('I approve, Stripbay <b>merges</b>');
  await waitFor(studio, rowIn('review', id));
  await desk.zoomOn(await fromBlockedToFoot(studio), { wait: false });
  await glide(studio, OFF_THE_DESK);
  await waitFor(studio, rowIn('merging', id));
  await pass(studio, 900);
  await stage.passChecks(id);
  await waitForGone(studio, rowIn('merging', id));
  await waitFor(studio, rowIn('closed', id));
  await pass(studio, 900);
  await desk.zoomOut();
}

// The camera just left: the caption turns once what it told is out of the way, and what comes next waits for both.
async function turnCaption({ studio, caption }: Desk, html: string): Promise<void> {
  await pass(studio, 300);
  await caption(html);
  await pass(studio, 700);
}

// What the agent writes, once the page shows it.
async function log(studio: Studio, stage: Stage, id: string, entry: Entry): Promise<void> {
  stage.log(id, entry);
  await waitFor(studio, { css: '.timeline .entry', text: entry.title });
}

// On the line of the name of the app, over nothing, a little above the microphone.
async function besideTheName(studio: Studio): Promise<Point> {
  const name = await boxOf(studio, '.page .head h1');
  const microphone = await boxOf(studio, MICROPHONE);
  return { x: microphone.x - 90, y: name.y + name.height / 2 };
}

// Doing and Todo, up to the end of the titles.
async function workToDo(studio: Studio): Promise<Rect> {
  const doing = await boxOf(studio, 'section[data-group="doing"]');
  const todo = await boxOf(studio, 'section[data-group="todo"]');
  return { x: doing.x, y: doing.y, width: 520, height: todo.y + todo.height - doing.y };
}

// Merging comes under Blocked, and Closed is at the foot of the window.
async function fromBlockedToFoot(studio: Studio): Promise<Rect> {
  const { x, y } = await boxOf(studio, 'section[data-group="blocked"]');
  return { x, y, width: 560, height: FOOT - y };
}

// Where a page that follows its end shows what comes in: the foot of the window, as wide as the timeline.
async function endOfColumn(studio: Studio): Promise<Rect> {
  const { x, width } = await boxOf(studio, COLUMN);
  const height = 280;
  return { x, y: FOOT - height, width, height };
}

// The page follows its end from there. It may have grown on the way: then a little more.
async function scrollToEnd(desk: Desk, ms: number): Promise<void> {
  for (let left = await distanceToEnd(desk); left > 1; left = await distanceToEnd(desk)) {
    await scroll(desk.studio, Math.ceil(left) + 20, ms); // past the end: the wheel stops there
  }
}

async function distanceToEnd(desk: Desk): Promise<number> {
  return z.number().parse(await desk.inApp('document.documentElement.scrollHeight - innerHeight - scrollY'));
}

async function timeInApp(desk: Desk): Promise<number> {
  return z.number().parse(await desk.inApp('Date.now()'));
}

// In the box still, right over the button: the way down to it crosses no other, whose tooltip would open.
async function aboveAnswer(studio: Studio): Promise<Point> {
  const button = await boxOf(studio, ANSWER_BUTTON);
  return { x: button.x + button.width / 2, y: studio.pointer.y };
}

// In the gap between the timeline and the agent, over nothing.
async function besideColumn(studio: Studio): Promise<Point> {
  const column = await boxOf(studio, COLUMN);
  return { x: column.x + column.width + 18, y: 420 };
}

// STORM merges its pull requests by hand in the demo: here, Approve has Stripbay do it.
async function letStripbayMerge(url: string): Promise<void> {
  const response = await fetch(`${url}/api/apps/${STORY.app}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ manualMerge: false }),
  });
  if (!response.ok) throw new Error(`Could not let Stripbay merge: ${await response.text()}`);
}
