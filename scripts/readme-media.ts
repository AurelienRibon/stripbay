#!/usr/bin/env bun
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../src/server/spawn';
import { takeShot } from '../src/shot/capture';
import { openCast, type Cast } from './film/cast';
import { openStage, type Stage } from './film/stage';
import { demoHome, startDemo, stopDemo } from './readme/demo';
import {
  CHART_APPROVED,
  CHART_HANDED_OVER,
  CHART_REOPENED,
  EXPORT_ANSWERED,
  EXPORT_ASKS,
  FACE_ID_HANDED_OVER,
  FACE_ID_SENT_BACK,
  HERO,
  SYNC_ANSWERED,
  SYNC_ASKS,
  TYPED as HERO_TYPED,
} from './readme/hero';
import { LIFE, TYPED } from './readme/life';
import {
  CHECKOUT,
  CHECKOUT_ASKS,
  CHECKOUT_BACK_AT_WORK,
  CRAFTLY,
  LUCK,
  OPENS_ON,
  STATS,
  STATS_HANDED_OVER,
} from './readme/projects';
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
  keepTime,
  pass,
  rest,
  rowIn,
  scroll,
  startClock,
  still,
  topOf,
  type,
  visit,
  waitFor,
  waitForGone,
  type Point,
  type Rect,
  type Studio,
  type Target,
} from './readme/studio';

// The images of README.md and of the site, and the films of the site, captured from the demo into docs/images:
//   bun scripts/readme-media.ts [name]...   all of them, or only the ones named (tickets, life, answer...)
// Run it again when the interface changed. It starts a demo of its own on fresh data, since the films act on it
// (they answer a question, launch an agent), and stops it when done. It needs a browser, as `stripbay shot` does,
// and ffmpeg for the films.
//
// GitHub shows a README about 830 px wide: a still is framed near that width, at 2 device pixels per CSS pixel. A
// film is at the same scale and 60 frames a second: an MP4 that loops on the site, and its poster, the PNG of its first
// frame. It is rendered frame by frame, on a clock of the page's own: the page runs in real time until it starts.

const OUT = join(ROOT, 'docs/images');
const MARGIN = 16;
const FILM_SCALE = 2; // device pixels per CSS pixel, as for a still: the text of a film stays sharp
const NOTCH = 12; // how far the app selected in the sidebar reaches over the page
const LIST_HEIGHT = 840; // of the window on the ticket list: the chat button floats between two rows, over none
const REVIEW_WIDTH = 1340; // of the window on a ticket in review: its two screenshots fit on one row
// Of the window on the timeline of a ticket: its column takes its whole 820 px (web/src/views/TicketView.vue), so the
// capture is as wide as the films of the site and its text no taller than it needs.
const TIMELINE_WIDTH = 1480;
const ANSWER_HEIGHT = 700; // the header of the ticket, its question, and room for the answer and what follows it
const LIFE_VIEW = { width: 1080, height: 640 }; // the list moves in the frame, with room under it and under the chat
const HERO_VIEW = { width: 1440, height: 968 }; // the window of tickets-list.png, down to Closed and the row under it
// The whole window, sidebar and all, which the site shows about 840 px wide: the sidebar fits it to its foot, and the
// list of STORM ends between two rows.
const PROJECTS_VIEW = { width: 960, height: 620 };
// A whole number of each pulse on screen: 1.8 s (the dot of an agent), 1.6 and 3.2 s (a raised hand), 2.4 s (the dot
// of an app). The clock of the film starts them all with it (film/clock.ts): they end it as they start it.
const HERO_MS = 28_800;
const LINGER_MS = 30_000; // a ticket just closed shows under Closed that long (MS.recent, web/src/app/glide.ts)
const FOLDS_AT_MS = 500; // when the ticket the film opens on goes into Closed, a few hundred ms later on screen
const TIMES_HELD_MS = 1500; // for the page to show the times of the rows the cast holds still
const ABOVE_THE_BAR = { x: 760, y: -40 }; // where the pointer comes from: over no row
// When the model of the demo rewrites a ticket typed in a film, and its agent starts after: a film rendered frame by
// frame would show both at once. The title retyped (web/src/lib/retype.ts) is read in Todo before the ticket goes.
const REWRITE_MS = 1800;
const LAUNCH_MS = 1200;
const TYPED_KEY_MS = 36; // a line typed in a hurry
const DICTATED_KEY_MS = 12; // a dictation written down: a few lines in less than 5 s
const BAR = '.quick-add textarea';
const OVER_THE_BAR = { x: LIFE_VIEW.width - 380, y: 36 }; // on the line of the name of the app, over nothing
const BY_THE_NAME = { x: PROJECTS_VIEW.width - 400, y: 40 }; // the same, in the window of the sidebar film
const TICKET_TITLE = '#ticket-header h1';
const TICKET_DESCRIPTION = '.description .prose';
const CARD = { width: 1200, height: 630 }; // what the sites that show a shared link expect
// The markers of an app in the sidebar (web/src/components/AppSidebar.vue): work to review, a ticket that needs you.
const TO_REVIEW = '.marker.finished';
const NEEDS_YOU = '.marker:not(.doing, .finished, .waiting)';
// The browser underlines in red the words its dictionary lacks: not in a film.
const NO_SPELLCHECK = `for (const field of document.querySelectorAll('textarea')) field.spellcheck = false`;
// What the film of the sidebar leaves out: the usage of Claude, whose orange ring would compete with the dot of an app
// that needs you, and what crowds the top of a list or floats over it: the pins, the type filters, the chat button.
// The bar keeps some of the room the filters left under it. The sidebar keeps the width it has in a wider window,
// where the name of an app has room beside its markers.
const UNCROWDED_CSS = [
  ':root { --sidebar-width: 244px !important }',
  '.sidebar .usage, .shelf, .filters, .dock { display: none !important }',
  '.quick-add { margin-bottom: var(--s4) !important }',
].join('\n');
const UNCROWDED = `document.head.insertAdjacentHTML('beforeend', ${JSON.stringify(`<style>${UNCROWDED_CSS}</style>`)})`;

// Stills first: they show the demo as it is seeded. Then the films, which change it. The card comes after the
// tickets: it shows their list. The film of the sidebar comes first of the films, which each change one app: it shows
// them all, as seeded.
const MEDIA = { tickets, card, request, timeline, review, 'no-code': noCode, projects, life, answer, rewrite, hero };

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
// themes. And the page without the sidebar, in a wider window, for the card of the site.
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
  await inStudio(demo, { width: TIMELINE_WIDTH, height: 3400 }, async (studio) => {
    await visit(studio, '/t/STORM-7', { scale: 2 });
    const timeline = await boxOf(studio, 'section.timeline', MARGIN);
    const problem = await boxOf(studio, { css: '.timeline .entry', text: 'calls an API removed' }, MARGIN);
    const asked = await boxOf(studio, '.timeline .entry.framed .content', MARGIN);
    await still(studio, file('request.png'), upTo({ ...timeline, y: problem.y }, bottom(asked)));
  });
}

// The start of a timeline, on a ticket that went through Stripbay for real: what the agent measured, decided,
// fixed on its way and ran into.
async function timeline(demo: string): Promise<void> {
  await inStudio(demo, { width: TIMELINE_WIDTH, height: 3600 }, async (studio) => {
    await visit(studio, '/t/BAY-7', { scale: 2 });
    const problem = await boxOf(studio, { css: '.timeline .entry', text: 'Two previews killed each other' });
    await still(studio, file('timeline.png'), upTo(await boxOf(studio, 'section.timeline', MARGIN), bottom(problem)));
  });
}

// Work handed over for review: the summary, its evidence, the pull requests, and Approve. The window is wide enough
// for the two screenshots of the summary to sit side by side.
async function review(demo: string): Promise<void> {
  await inReview(demo, 'BRICK-2', 'review.png');
}

// The same for a ticket with no code: its summary, a chart and a report, and Approve, with no pull request.
async function noCode(demo: string): Promise<void> {
  await inReview(demo, 'STORM-11', 'no-code.png');
}

async function inReview(demo: string, ticketId: string, name: string): Promise<void> {
  await inStudio(demo, { width: REVIEW_WIDTH, height: 3000 }, async (studio) => {
    await visit(studio, `/t/${ticketId}`, { scale: 2 });
    const banner = await boxOf(studio, '.banner', MARGIN);
    const side = await boxOf(studio, '.side', MARGIN);
    await still(studio, file(name), {
      x: banner.x,
      y: 0,
      width: right(side) - banner.x,
      height: bottom(banner),
    });
  });
}

// Many apps in one window: the sidebar lists them, each with markers for what waits in it. An agent hands its work over
// in one app, and an agent asks a question in another: the owner goes to each from the sidebar. The whole window is
// filmed. Craftly is left as the film found it, for the film of the rewrite.
async function projects(demo: string): Promise<void> {
  await inFilmStudio(demo, PROJECTS_VIEW, FILM_SCALE, async (studio) => {
    await keepTime(studio);
    await visit(studio, `/a/${OPENS_ON}`);
    await arrange(studio, UNCROWDED);
    const luck = openCast(demoHome(), LUCK);
    const craftly = openCast(demoHome(), CRAFTLY);
    const scene = () => switchingApps(studio, luck, craftly);
    await film(studio, file('projects'), { x: 0, y: 0, ...PROJECTS_VIEW }, scene);
    craftly.move([CHECKOUT_BACK_AT_WORK]);
  });
}

// The life of a ticket, on the page of an app with one other ticket open, in review. Typed in the bar, an agent
// picked for it, sent with the button of the bar. It waits in Todo while a model rewrites it, goes to Doing as its
// agent takes it, then to review with its pull request. Approved, it goes to Merging, and closes once merged.
async function life(demo: string): Promise<void> {
  const stage = openStage(demoHome(), demo, LIFE);
  await stage.setTheScene();
  await inFilmStudio(demo, LIFE_VIEW, FILM_SCALE, async (studio) => {
    await keepTime(studio);
    await visit(studio, `/a/${LIFE.app}`);
    await arrange(studio, NO_SPELLCHECK);
    holdTheModel(stage);
    await film(studio, file('ticket-life'), await pageFrame(studio), () => liveTicket(studio, stage));
  });
}

// An agent asks a question: it sits in the timeline of its ticket, under the steps that led to it. You answer
// there, and the ticket is back in the hands of an agent. The window is shorter than the page and opens on the
// first step, under the header of the ticket: a page at its end follows its last entry, and would take the
// question out of the frame.
async function answer(demo: string): Promise<void> {
  await inFilmStudio(demo, { width: TIMELINE_WIDTH, height: ANSWER_HEIGHT }, FILM_SCALE, async (studio) => {
    await keepTime(studio);
    await visit(studio, '/t/BRICK-4');
    const header = await boxOf(studio, '#ticket-header');
    const firstStep = await boxOf(studio, { css: '.timeline .entry', text: 'Found 312 duplicates' });
    await arrange(studio, `window.scrollTo(0, ${firstStep.y - header.height - MARGIN})`);
    await arrange(studio, NO_SPELLCHECK);
    await pass(studio, 300);
    const timeline = await boxOf(studio, 'section.timeline', MARGIN);
    await film(studio, file('answer'), { ...timeline, y: 0, height: ANSWER_HEIGHT }, async () => {
      await pass(studio, 2400);
      await click(studio, '.timeline .entry.framed textarea');
      await type(studio, 'Dedupe on the server, with an idempotency key.');
      await pass(studio, 600);
      await click(studio, { css: '.timeline .entry.framed button', text: 'Answer' });
      await pass(studio, 3200);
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
    await keepTime(studio);
    await visit(studio, `/a/${REWRITE.app}`);
    await arrange(studio, NO_SPELLCHECK);
    holdTheModel(stage);
    await film(studio, file('rewrite'), await pageFrame(studio), () => rewrittenTicket(studio, stage));
  });
}

// The first film of the site: the page of an app at work, its tickets moving by themselves, and one typed in its bar
// that goes all the way to Closed. It loops: it opens on that ticket as the loop before left it, just closed, in
// sight under Closed until it goes in. The times of the rows hold still from right before the film (openCast).
async function hero(demo: string): Promise<void> {
  const stage = openStage(demoHome(), demo, HERO);
  await stage.setTheScene();
  await inFilmStudio(demo, HERO_VIEW, FILM_SCALE, async (studio) => {
    await keepTime(studio);
    await visit(studio, `/a/${HERO.app}`);
    await arrange(studio, NO_SPELLCHECK);
    const before = await stage.loopBefore();
    await waitFor(studio, rowIn('review', before));
    await stage.approve(before);
    const approvedAt = performance.now();
    await rest(approvedAt + LINGER_MS - FOLDS_AT_MS - TIMES_HELD_MS - performance.now());
    const cast = openCast(demoHome(), HERO.app);
    await rest(approvedAt + LINGER_MS - FOLDS_AT_MS - performance.now());
    studio.pointer = ABOVE_THE_BAR;
    holdTheModel(stage);
    const scene = () => busyList(studio, stage, cast, before);
    await film(studio, file('hero'), await pageFrame(studio), scene, HERO_MS);
  });
}

// A still moment on STORM, then a marker comes on Luck in the sidebar: work to review. Luck is marked, a moment to see
// why, and opened by the pointer, which comes from below the window: Approve, and the marker leaves. Meanwhile a marker
// comes on Craftly: a ticket needs you. Marked, opened. Between its clicks, the pointer waits over nothing, on the line
// of the name of the app, away from the sidebar and from the list, which move.
async function switchingApps(studio: Studio, luck: Cast, craftly: Cast): Promise<void> {
  await pass(studio, 1500);
  luck.move([STATS_HANDED_OVER]);
  await openWhenMarked(studio, LUCK, TO_REVIEW);
  await waitFor(studio, rowIn('review', STATS));
  await pass(studio, 1000);
  await click(studio, approveButton(STATS));
  await glide(studio, BY_THE_NAME);
  await waitForGone(studio, appRow(LUCK, TO_REVIEW));
  await pass(studio, 1400);
  craftly.move([CHECKOUT_ASKS]);
  await openWhenMarked(studio, CRAFTLY, NEEDS_YOU);
  await waitFor(studio, rowIn('blocked', CHECKOUT));
  await pass(studio, 2000);
}

// Each state of the ticket stays long enough to be read. The pointer waits aside, over no row, while the ticket moves.
async function liveTicket(studio: Studio, stage: Stage): Promise<void> {
  const aside = { x: LIFE_VIEW.width - 320, y: LIFE_VIEW.height - 150 };
  await pass(studio, 1200);
  await typeInBar(studio, TYPED, TYPED_KEY_MS);
  await pass(studio, 400);
  await startWithAgent(studio);
  const id = await stage.newTicket();
  const since = startClock(studio);
  await glide(studio, aside);
  await rewriteThenLaunch(stage, since);
  await waitFor(studio, rowIn('doing', id));
  stage.nameSession(id);
  await pass(studio, 1000);
  await stage.openPr(id);
  await pass(studio, 600);
  stage.handOver(id);
  await waitFor(studio, rowIn('review', id));
  await pass(studio, 1300);
  await click(studio, approveButton(id));
  await glide(studio, aside);
  await waitFor(studio, rowIn('merging', id));
  await pass(studio, 1200);
  await stage.passChecks(id);
  await waitForGone(studio, rowIn('merging', id));
  await pass(studio, 2000);
}

// The pointer waits aside while the model rewrites the ticket. On its page, it scrolls the description up under the
// header, which stays, and rests above the title while the title and the description are pointed at in turn.
async function rewrittenTicket(studio: Studio, stage: Stage): Promise<void> {
  const aside = { x: LIFE_VIEW.width - 160, y: LIFE_VIEW.height - 120 };
  const { title } = REWRITE.rewrite;
  await pass(studio, 300);
  await typeInBar(studio, DICTATED, DICTATED_KEY_MS);
  await pass(studio, 300);
  await startWithAgent(studio);
  const id = await stage.newTicket();
  const since = startClock(studio);
  await glide(studio, aside);
  await rewriteThenLaunch(stage, since);
  await waitFor(studio, { css: rowIn('doing', id), text: title });
  stage.nameSession(id);
  await pass(studio, 200);
  await click(studio, rowIn('doing', id));
  await waitFor(studio, { css: TICKET_TITLE, text: title });
  await glide(studio, await overTheCrumbs(studio));
  await scroll(studio, await underHeader(studio, TICKET_DESCRIPTION));
  await pass(studio, 300); // the page settles, the browser films each frame of the mark again
  await circle(studio, TICKET_TITLE);
  await pass(studio, 1100);
  await circle(studio, TICKET_DESCRIPTION);
  await pass(studio, 2000);
}

// A still second, one ticket moves, another still second, two move, and so on. In the middle, a bug is typed in the
// bar and sent to an agent: the pointer comes for it from above and leaves by the side. The model rewrites it and its
// agent starts when the film says, as they would in real time. The ticket of the loop before, in sight at first, goes
// into Closed and is forgotten there, its number given to the one typed. The last move leaves time for the color of
// the rows that landed to fade.
async function busyList(studio: Studio, stage: Stage, cast: Cast, before: string): Promise<void> {
  const at = startClock(studio);
  await at(2600);
  cast.move([FACE_ID_HANDED_OVER, CHART_APPROVED], before);
  await at(4400);
  cast.move([SYNC_ASKS]);
  await at(5800);
  await typeInBar(studio, HERO_TYPED, TYPED_KEY_MS);
  await pass(studio, 400);
  await startWithAgent(studio);
  const id = await stage.newTicket();
  await glide(studio, { x: HERO_VIEW.width + 40, y: studio.pointer.y });
  await at(13_000);
  stage.release('rewrite');
  await at(14_600);
  stage.release('launch');
  await waitFor(studio, rowIn('doing', id));
  await at(17_600);
  cast.move([CHART_REOPENED, EXPORT_ANSWERED]);
  await at(18_600);
  await stage.openPr(id);
  await at(19_200);
  stage.handOver(id);
  await at(20_600);
  cast.move([FACE_ID_SENT_BACK, SYNC_ANSWERED]);
  await at(22_400);
  await stage.approve(id);
  await at(23_800);
  cast.move([CHART_HANDED_OVER, EXPORT_ASKS]);
  await at(HERO_MS);
}

// Once the marker shows on the row of the app in the sidebar, the row is marked, held a moment for the marker to be
// seen, and clicked. The pointer leaves it at once, and with it the tooltip of the name of the app.
async function openWhenMarked(studio: Studio, app: string, marker: string): Promise<void> {
  await waitFor(studio, appRow(app, marker));
  await circle(studio, appRow(app));
  await pass(studio, 1000);
  await click(studio, appRow(app));
  await glide(studio, BY_THE_NAME);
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
  await pass(studio, 500);
  await click(studio, { css: '.presets .preset', text: 'Opus High' });
  await pass(studio, 400);
  await click(studio, { css: '.quick-add button[type="submit"]', text: 'Start' });
}

// The model and the agent of the demo keep their answers for the ticket the film types until it releases them.
function holdTheModel(stage: Stage): void {
  stage.hold('rewrite');
  stage.hold('launch');
}

// The rewrite of the typed ticket, then the start of its agent, timed from when it was added (`since`).
async function rewriteThenLaunch(stage: Stage, since: (ms: number) => Promise<void>): Promise<void> {
  await since(REWRITE_MS);
  stage.release('rewrite');
  await since(REWRITE_MS + LAUNCH_MS);
  stage.release('launch');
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

// The row of the app in the sidebar, or a marker on it.
function appRow(app: string, marker = ''): string {
  return `.sidebar a[href="/a/${app}"] ${marker}`.trimEnd();
}

// Approve, on the row of the ticket in review.
function approveButton(ticketId: string): Target {
  return { css: `section[data-group="review"] .row:has(a[href="/t/${ticketId}"]) button`, text: 'Approve' };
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
