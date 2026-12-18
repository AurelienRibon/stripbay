#!/usr/bin/env bun
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../src/server/spawn';
import { takeShot } from '../src/shot/capture';
import { openStage, type Stage } from './film/stage';
import { demoHome, startDemo, stopDemo } from './readme/demo';
import { LIFE, TYPED } from './readme/life';
import { DICTATED, REWRITE } from './readme/rewrite';
import {
  arrange,
  boxOf,
  circle,
  click,
  film,
  glide,
  inFilmStudio,
  inStudio,
  rest,
  rowIn,
  scroll,
  still,
  topOf,
  type,
  visit,
  waitFor,
  waitForGone,
  type Point,
  type Rect,
  type Studio,
} from './readme/studio';

// The images of README.md and of the site, and the films of the site, captured from the demo into docs/images:
//   bun scripts/readme-media.ts [name]...   all of them, or only the ones named (tickets, life, answer...)
// Run it again when the interface changed. It starts a demo of its own on fresh data, since the films act on it
// (they answer a question, launch an agent), and stops it when done. It needs a browser, as `stripbay shot` does,
// and ffmpeg for the films.
//
// GitHub shows a README about 830 px wide: a still is framed near that width, at 2 device pixels per CSS pixel. A
// film is the page as the browser paints it, at the same scale and 50 frames a second: an MP4 that loops on the site,
// and its poster, the PNG of its first frame.

const OUT = join(ROOT, 'docs/images');
const MARGIN = 16;
const FILM_SCALE = 2; // device pixels per CSS pixel, as for a still: the text of a film stays sharp
const NOTCH = 12; // how far the app selected in the sidebar reaches over the page
const LIST_HEIGHT = 840; // of the window on the ticket list: the chat button floats between two rows, over none
const REVIEW_WIDTH = 1340; // of the window on a ticket in review: its two screenshots fit on one row
const ANSWER_HEIGHT = 700; // the header of the ticket, its question, and room for the answer and what follows it
const LIFE_VIEW = { width: 1080, height: 640 }; // the list moves in the frame, with room under it and under the chat
const TYPED_KEY_MS = 36; // a line typed in a hurry
const DICTATED_KEY_MS = 12; // a dictation written down: a few lines in less than 5 s
const BAR = '.quick-add textarea';
const OVER_THE_BAR = { x: LIFE_VIEW.width - 380, y: 36 }; // on the line of the name of the app, over nothing
const TICKET_TITLE = '#ticket-header h1';
const TICKET_DESCRIPTION = '.description .prose';
const CARD = { width: 1200, height: 630 }; // what the sites that show a shared link expect
// The browser underlines in red the words its dictionary lacks: not in a film.
const NO_SPELLCHECK = `for (const field of document.querySelectorAll('textarea')) field.spellcheck = false`;

// Stills first: they show the demo as it is seeded. Then the films, which change it. The card comes after the
// tickets: it shows their list.
const MEDIA = { tickets, card, request, timeline, review, life, answer, rewrite };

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

// Work handed over for review: the summary, its evidence, the pull requests, and Approve. The window is wide enough
// for the two screenshots of the summary to sit side by side.
async function review(demo: string): Promise<void> {
  await inStudio(demo, { width: REVIEW_WIDTH, height: 3000 }, async (studio) => {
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

// The life of a ticket, on the page of an app with one other ticket open, in review. Typed in the bar, an agent
// picked for it, sent with the button of the bar. It waits in Todo while a model rewrites it, goes to Doing as its
// agent takes it, then to review with its pull request. Approved, it goes to Merging, and closes once merged.
async function life(demo: string): Promise<void> {
  const stage = openStage(demoHome(), demo, LIFE);
  await stage.setTheScene();
  await inFilmStudio(demo, LIFE_VIEW, FILM_SCALE, async (studio) => {
    await visit(studio, `/a/${LIFE.app}`);
    await arrange(studio, NO_SPELLCHECK);
    await film(studio, file('ticket-life'), await pageFrame(studio), () => liveTicket(studio, stage));
  });
}

// An agent asks a question: it sits in the timeline of its ticket, under the steps that led to it. You answer
// there, and the ticket is back in the hands of an agent. The window is shorter than the page and opens on the
// first step, under the header of the ticket: a page at its end follows its last entry, and would take the
// question out of the frame.
async function answer(demo: string): Promise<void> {
  await inFilmStudio(demo, { width: 1280, height: ANSWER_HEIGHT }, FILM_SCALE, async (studio) => {
    await visit(studio, '/t/BRICK-4');
    const header = await boxOf(studio, '#ticket-header');
    const firstStep = await boxOf(studio, { css: '.timeline .entry', text: 'Found 312 duplicates' });
    await arrange(studio, `window.scrollTo(0, ${firstStep.y - header.height - MARGIN})`);
    await arrange(studio, NO_SPELLCHECK);
    await rest(300);
    const timeline = await boxOf(studio, 'section.timeline', MARGIN);
    await film(studio, file('answer'), { ...timeline, y: 0, height: ANSWER_HEIGHT }, async () => {
      await rest(2400);
      await click(studio, '.timeline .entry.framed textarea');
      await type(studio, 'Dedupe on the server, with an idempotency key.');
      await rest(600);
      await click(studio, { css: '.timeline .entry.framed button', text: 'Answer' });
      await rest(3200);
    });
  });
}

// A bug told in the bar of an app as one says it out loud, a few loose lines, and sent to an agent. It waits in Todo
// while a model rewrites it, its title retyped in its row, and goes to Doing as its agent takes it. Its page then
// shows the title and the description the model wrote, each pointed at in turn.
async function rewrite(demo: string): Promise<void> {
  const stage = openStage(demoHome(), demo, REWRITE);
  await stage.setTheScene();
  await inFilmStudio(demo, LIFE_VIEW, FILM_SCALE, async (studio) => {
    await visit(studio, `/a/${REWRITE.app}`);
    await arrange(studio, NO_SPELLCHECK);
    await film(studio, file('rewrite'), await pageFrame(studio), () => rewrittenTicket(studio, stage));
  });
}

// Each state of the ticket stays long enough to be read. The pointer waits aside, over no row, while the ticket moves.
async function liveTicket(studio: Studio, stage: Stage): Promise<void> {
  const aside = { x: LIFE_VIEW.width - 320, y: LIFE_VIEW.height - 150 };
  await rest(1200);
  await typeInBar(studio, TYPED, TYPED_KEY_MS);
  await rest(400);
  await startWithAgent(studio);
  const id = await stage.newTicket();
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

// The pointer waits aside while the model rewrites the ticket. On its page, it scrolls the description up under the
// header, which stays, and rests above the title while the title and the description are pointed at in turn.
async function rewrittenTicket(studio: Studio, stage: Stage): Promise<void> {
  const aside = { x: LIFE_VIEW.width - 160, y: LIFE_VIEW.height - 120 };
  const { title } = REWRITE.rewrite;
  await rest(300);
  await typeInBar(studio, DICTATED, DICTATED_KEY_MS);
  await rest(300);
  await startWithAgent(studio);
  const id = await stage.newTicket();
  await glide(studio, aside);
  await waitFor(studio, { css: rowIn('doing', id), text: title });
  stage.nameSession(id);
  await rest(200);
  await click(studio, rowIn('doing', id));
  await waitFor(studio, { css: TICKET_TITLE, text: title });
  await glide(studio, await overTheCrumbs(studio));
  await scroll(studio, await underHeader(studio, TICKET_DESCRIPTION));
  await rest(300); // the page settles, the browser films each frame of the mark again
  await circle(studio, TICKET_TITLE);
  await rest(1100);
  await circle(studio, TICKET_DESCRIPTION);
  await rest(2000);
}

// A click in the bar, and the pointer out of the way of the text, above the bar, which grows down.
async function typeInBar(studio: Studio, text: string, msPerKey: number): Promise<void> {
  await click(studio, BAR);
  await glide(studio, OVER_THE_BAR);
  await type(studio, text, msPerKey);
}

// An agent picked in the popup of the bar, and the ticket sent with the button of the bar.
async function startWithAgent(studio: Studio): Promise<void> {
  await click(studio, { css: '.quick-add .controls button', text: 'No agent' });
  await rest(500);
  await click(studio, { css: '.presets .preset', text: 'Opus High' });
  await rest(400);
  await click(studio, { css: '.quick-add button[type="submit"]', text: 'Start' });
}

// How far to scroll the page of a ticket for the element to show right under its header, which stays.
async function underHeader(studio: Studio, target: string): Promise<number> {
  return (await topOf(studio, target)) - bottom(await boxOf(studio, '#ticket-header')) - MARGIN;
}

// On the line of the crumbs of a ticket, between them and the button at its end, over nothing: the header stays as
// the page scrolls, and the title, under it, lights up under a pointer.
async function overTheCrumbs(studio: Studio): Promise<Point> {
  const crumbs = await boxOf(studio, '#ticket-header .crumbs');
  return { x: LIFE_VIEW.width - 300, y: crumbs.y + crumbs.height / 2 };
}

// The page of an app, or of a ticket, without the sidebar.
async function pageFrame(studio: Studio): Promise<Rect> {
  const page = await boxOf(studio, 'main');
  return { ...page, x: page.x + NOTCH, width: page.width - NOTCH };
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
