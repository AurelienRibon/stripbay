#!/usr/bin/env bun
import { join } from 'node:path';
import { ROOT } from '../src/server/spawn';
import { startDemo, stopDemo } from './readme/demo';
import {
  arrange,
  boxOf,
  click,
  film,
  inStudio,
  pressEnter,
  rest,
  still,
  type,
  visit,
  type Rect,
} from './readme/studio';

// The images and the GIFs of README.md, captured from the demo into docs/images:
//   bun scripts/readme-media.ts [name]...   all of them, or only the ones named (tickets, answer...)
// Run it again when the interface changed. It starts a demo of its own on fresh data, since the films act on it
// (they answer a question, launch an agent), and stops it when done. It needs a browser, as `stripbay shot` does.
//
// GitHub shows a README about 830 px wide: a still is framed near that width, at 2 device pixels per CSS pixel,
// and a film is a GIF at 1, so that its text stays readable and its file light.

const OUT = join(ROOT, 'docs/images');
const MARGIN = 16;
const NOTCH = 12; // how far the app selected in the sidebar reaches over the page

// Stills first: they show the demo as it is seeded. Then the launch, on a page where the answer moves a ticket.
const MEDIA = { tickets, request, timeline, review, agents, launch, answer };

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
// themes.
async function tickets(demo: string): Promise<void> {
  await inStudio(demo, { width: 1280, height: 800 }, async (studio) => {
    await visit(studio, '/a/storm', { scale: 2 });
    await still(studio, file('tickets.png'));
    await visit(studio, '/a/storm', { scale: 2, dark: true });
    await still(studio, file('tickets-dark.png'));
  });
}

// A command auto mode refused, explained before you allow it: the call at the top of the list, which opens by
// itself.
async function request(demo: string): Promise<void> {
  await inStudio(demo, { width: 1440, height: 2000 }, async (studio) => {
    await visit(studio, '/', { scale: 2 });
    const call = await boxOf(studio, '.call.open');
    await still(studio, file('request.png'), upTo(await boxOf(studio, '.call.open', MARGIN), bottom(call)));
  });
}

// The start of a timeline: what the agent found, decided and asked, and your answer.
async function timeline(demo: string): Promise<void> {
  await inStudio(demo, { width: 1280, height: 3000 }, async (studio) => {
    await visit(studio, '/t/BRICK-2', { scale: 2 });
    const answer = await boxOf(studio, { css: '.timeline .entry', text: 'The contract price' });
    await still(studio, file('timeline.png'), upTo(await boxOf(studio, 'section.timeline', MARGIN), bottom(answer)));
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

// A ticket typed in a few words, and an agent at work on it a click later.
async function launch(demo: string): Promise<void> {
  await inStudio(demo, { width: 1080, height: 800 }, async (studio) => {
    await visit(studio, '/a/brickwise');
    const page = await boxOf(studio, 'main');
    const frame = { ...page, x: page.x + NOTCH, width: page.width - NOTCH };
    await film(studio, file('launch.gif'), frame, async () => {
      await rest(1000);
      await click(studio, '.quick-add textarea');
      await type(studio, 'Tenants cannot upload a lease PDF over 10 MB');
      await rest(500);
      await click(studio, { css: '.quick-add .controls button', text: 'No agent' });
      await rest(1200);
      await click(studio, { css: 'button', text: 'Launch once added' });
      await rest(700);
      await pressEnter(studio);
      await rest(3500);
    });
  });
}

// An agent asks a question: you read what it was doing, answer, and it is back at work.
async function answer(demo: string): Promise<void> {
  await inStudio(demo, { width: 1440, height: 900 }, async (studio) => {
    await visit(studio, '/');
    await arrange(studio, `document.querySelector('.call.open .toggle').click()`); // the first call opens by itself
    await arrange(studio, `document.querySelector('section.main').style.scrollMarginTop = '${MARGIN}px'`);
    await arrange(studio, `document.querySelector('section.main').scrollIntoView()`);
    await rest(600);
    const list = await boxOf(studio, 'section.main', MARGIN);
    await film(studio, file('answer.gif'), { ...list, height: 720 }, async () => {
      await rest(1200);
      await click(studio, '.toggle[aria-label^="Question on BRICK-4"]');
      await rest(1800);
      await click(studio, { css: '.call.open .action', text: 'Show context' });
      await rest(2600);
      await click(studio, '.call.open textarea');
      await type(studio, 'Dedupe on the server, with an idempotency key.');
      await rest(600);
      await click(studio, { css: '.call.open button', text: 'Answer' });
      await rest(2600);
    });
  });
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
