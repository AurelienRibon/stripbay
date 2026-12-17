#!/usr/bin/env bun
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../src/server/spawn';
import { takeShot } from '../src/shot/capture';
import { openStage, type Stage } from './film/stage';
import { demoHome, startDemo, stopDemo } from './readme/demo';
import { LIFE, TYPED } from './readme/life';
import {
  arrange,
  boxOf,
  click,
  film,
  glide,
  inFilmStudio,
  inStudio,
  rest,
  rowIn,
  still,
  type,
  visit,
  waitFor,
  waitForGone,
  type Rect,
  type Studio,
} from './readme/studio';

// The images and the GIFs of README.md and of the site, captured from the demo into docs/images:
//   bun scripts/readme-media.ts [name]...   all of them, or only the ones named (tickets, answer...)
// Run it again when the interface changed. It starts a demo of its own on fresh data, since the films act on it
// (they answer a question, launch an agent), and stops it when done. It needs a browser, as `stripbay shot` does.
//
// GitHub shows a README about 830 px wide: a still is framed near that width, at 2 device pixels per CSS pixel,
// and a film is a GIF at 1, so that its text stays readable and its file light. A film is the page as the browser
// paints it, at 50 frames a second.

const OUT = join(ROOT, 'docs/images');
const MARGIN = 16;
const NOTCH = 12; // how far the app selected in the sidebar reaches over the page
const LIST_HEIGHT = 840; // of the window on the ticket list: the chat button floats between two rows, over none
const ANSWER_HEIGHT = 700; // the header of the ticket, its question, and room for the answer and what follows it
const LIFE_VIEW = { width: 1080, height: 640 }; // the list moves in the frame, with room under it and under the chat
const BAR = '.quick-add textarea';
const CARD = { width: 1200, height: 630 }; // what the sites that show a shared link expect
// The browser underlines in red the words its dictionary lacks: not in a film.
const NO_SPELLCHECK = `for (const field of document.querySelectorAll('textarea')) field.spellcheck = false`;

// Stills first: they show the demo as it is seeded. Then the films, which change it. The card comes after the
// tickets: it shows their list.
const MEDIA = { tickets, card, request, timeline, review, agents, life, answer };

const names = Bun.argv.slice(2);
const unknown = names.filter((name) => !(name in MEDIA));
if (unknown.length) {
  console.error(`Unknown: ${unknown.join(', ')}. Known: ${Object.keys(MEDIA).join(', ')}`);
  process.exit(1);
}

const demo = await startDemo();
try {
  for (const [name, capture] of Object.entries(MEDIA)) {
    if (names.length === 0 || names.includes(name)) await capture(demo);
  }
} finally {
  await stopDemo();
}

// The image the README opens on: the page of an app, its tickets by status and what each one waits for. In both
// themes. And the page without the sidebar, in a wider window: the site opens on it, beside a sidebar of its own.
async function tickets(demo: string): Promise<void> {
  await inStudio(demo, { width: 1280, height: LIST_HEIGHT }, async (studio) => {
    await visit(studio, '/a/storm', { scale: 2 });
    await still(studio, file('tickets.png'));
    await visit(studio, '/a/storm', { scale: 2, dark: true });
    await still(studio, file('tickets-dark.png'));
  });
  await inStudio(demo, { width: 1440, height: LIST_HEIGHT }, async (studio) => {
    await visit(studio, '/a/storm', { scale: 2 });
    const page = await boxOf(studio, 'main');
    await still(studio, file('tickets-list.png'), { ...page, x: page.x + NOTCH, width: page.width - NOTCH });
  });
}

// The image a link to the site shows when shared: a page of the site, never published as such.
async function card(): Promise<void> {
  const url = pathToFileURL(join(ROOT, 'site/card.html')).href;
  await takeShot({ url, out: file('card.png'), ...CARD, full: false, dark: false, waitMs: 500 });
}

// A command auto mode refused, explained before you allow it, where it happens: in the timeline of its ticket,
// after the steps that led to it, down to its buttons.
async function request(demo: string): Promise<void> {
  await inStudio(demo, { width: 1280, height: 3400 }, async (studio) => {
    await visit(studio, '/t/STORM-6', { scale: 2 });
    const timeline = await boxOf(studio, 'section.timeline', MARGIN);
    const problem = await boxOf(studio, { css: '.timeline .entry', text: 'calls an API removed' }, MARGIN);
    const asked = await boxOf(studio, '.timeline .entry.framed .content', MARGIN);
    await still(studio, file('request.png'), upTo({ ...timeline, y: problem.y }, bottom(asked)));
  });
}

// The start of a timeline, on a ticket that went through Stripbay for real: what the agent measured, decided,
// fixed on its way and ran into.
async function timeline(demo: string): Promise<void> {
  await inStudio(demo, { width: 1280, height: 3600 }, async (studio) => {
    await visit(studio, '/t/BAY-7', { scale: 2 });
    const problem = await boxOf(studio, { css: '.timeline .entry', text: 'Two previews killed each other' });
    await still(studio, file('timeline.png'), upTo(await boxOf(studio, 'section.timeline', MARGIN), bottom(problem)));
  });
}

// Work handed over for review: the summary, its evidence, the pull requests, and Approve.
async function review(demo: string): Promise<void> {
  await inStudio(demo, { width: 1280, height: 3000 }, async (studio) => {
    await visit(studio, '/t/BRICK-2', { scale: 2 });
    const banner = await boxOf(studio, '.banner', MARGIN);
    const side = await boxOf(studio, '.side', MARGIN);
    await still(studio, file('review.png'), {
      x: banner.x,
      y: 0,
      width: right(side) - banner.x,
      height: bottom(banner),
    });
  });
}

// Every agent on the machine, down to the ones at rest: those that need attention come first.
async function agents(demo: string): Promise<void> {
  await inStudio(demo, { width: 1280, height: 1400 }, async (studio) => {
    await visit(studio, '/agents', { scale: 2 });
    const table = await boxOf(studio, '.agents', MARGIN);
    const heading = await boxOf(studio, '.page .heading', MARGIN);
    const idle = await boxOf(studio, { css: '.agents .group', text: 'Idle' });
    await still(
      studio,
      file('agents.png'),
      upTo({ ...table, y: heading.y, height: bottom(table) - heading.y }, idle.y),
    );
  });
}

// The life of a ticket, on the page of an app with one other ticket open, in review. Typed in the bar, an agent
// picked for it, sent with the button of the bar. It waits in Todo while a model rewrites it, goes to Doing as its
// agent takes it, then to review with its pull request. Approved, it goes to Merging, and closes once merged.
async function life(demo: string): Promise<void> {
  const stage = openStage(demoHome(), demo, LIFE);
  await stage.setTheScene();
  await inFilmStudio(demo, LIFE_VIEW, 1, async (studio) => {
    await visit(studio, `/a/${LIFE.app}`);
    await arrange(studio, NO_SPELLCHECK);
    const page = await boxOf(studio, 'main');
    const frame = { ...page, x: page.x + NOTCH, width: page.width - NOTCH };
    await film(studio, file('ticket-life.gif'), frame, () => liveTicket(studio, stage));
  });
}

// An agent asks a question: it sits in the timeline of its ticket, under the steps that led to it. You answer
// there, and the ticket is back in the hands of an agent. The window is shorter than the page and opens on the
// first step, under the header of the ticket: a page at its end follows its last entry, and would take the
// question out of the frame.
async function answer(demo: string): Promise<void> {
  await inFilmStudio(demo, { width: 1280, height: ANSWER_HEIGHT }, 1, async (studio) => {
    await visit(studio, '/t/BRICK-4');
    const header = await boxOf(studio, '#ticket-header');
    const firstStep = await boxOf(studio, { css: '.timeline .entry', text: 'Found 312 duplicates' });
    await arrange(studio, `window.scrollTo(0, ${firstStep.y - header.height - MARGIN})`);
    await arrange(studio, NO_SPELLCHECK);
    await rest(300);
    const timeline = await boxOf(studio, 'section.timeline', MARGIN);
    await film(studio, file('answer.gif'), { ...timeline, y: 0, height: ANSWER_HEIGHT }, async () => {
      await rest(2400);
      await click(studio, '.timeline .entry.framed textarea');
      await type(studio, 'Dedupe on the server, with an idempotency key.');
      await rest(600);
      await click(studio, { css: '.timeline .entry.framed button', text: 'Answer' });
      await rest(3200);
    });
  });
}

// Each state of the ticket stays long enough to be read. The pointer waits aside, over no row, while the ticket moves.
async function liveTicket(studio: Studio, stage: Stage): Promise<void> {
  const aside = { x: LIFE_VIEW.width - 320, y: LIFE_VIEW.height - 150 };
  await rest(1200);
  await click(studio, BAR);
  await type(studio, TYPED);
  await rest(400);
  await click(studio, { css: '.quick-add .controls button', text: 'No agent' });
  await rest(700);
  await click(studio, { css: '.presets .preset', text: 'Opus High' });
  await rest(600);
  await click(studio, { css: '.quick-add button[type="submit"]', text: 'Start' });
  const id = await stage.newTicket();
  stage.rewrite(id);
  await glide(studio, aside);
  await waitFor(studio, rowIn('doing', id));
  stage.nameSession(id);
  await rest(1000);
  await stage.openPr(id);
  await rest(600);
  stage.handOver(id);
  await waitFor(studio, rowIn('review', id));
  await rest(1300);
  await click(studio, { css: `section[data-group="review"] .row:has(a[href="/t/${id}"]) button`, text: 'Approve' });
  await glide(studio, aside);
  await waitFor(studio, rowIn('merging', id));
  await rest(1200);
  await stage.passChecks(id);
  await waitForGone(studio, rowIn('merging', id));
  await rest(2000);
}

// The frame, cut at that height of the viewport.
function upTo(frame: Rect, y: number): Rect {
  return { ...frame, height: y - frame.y };
}

function bottom(box: Rect): number {
  return box.y + box.height;
}

function right(box: Rect): number {
  return box.x + box.width;
}

function file(name: string): string {
  return join(OUT, name);
}
