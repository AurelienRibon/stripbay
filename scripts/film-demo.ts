#!/usr/bin/env bun
import { resolve } from 'node:path';
import { z } from 'zod';
import { evaluate } from '../src/shot/page';
import { develop, shoot } from './film/camera';
import { DRESSING } from './film/dressing';
import { openStage, type Entry, type Stage } from './film/stage';
import { APP, CHECKED, FILM, FINDINGS, REQUEST, SUMMARY, TYPED } from './film/story';
import { demoHome, startDemo, stopDemo } from './readme/demo';
import {
  arrange,
  click,
  glide,
  inFilmStudio,
  point,
  rest,
  rowIn,
  scroll,
  topOf,
  type,
  visit,
  waitFor,
  type Studio,
} from './readme/studio';

// A 30 second film of Stripbay for a post, silent and readable on a phone:
//   bun scripts/film-demo.ts [out.mp4]
// A ticket typed in the bar of an app, an agent launched on it, its timeline filling by itself, a risky command
// allowed, the work handed over with a screenshot and a pull request, approved and merged. It runs on a demo of its
// own, where it plays the agent and GitHub (film/stage.ts), and films the browser as it paints (film/camera.ts).

const DEMO = 'film-demo';
const OUT = '/tmp/stripbay-film/stripbay-demo.mp4';
const VIEW = { width: 640, height: 360 };
const SCALE = 3; // 1920 x 1080
// How long each beat lasts, from what the scene does to the next: long enough for what it shows to be read.
const LANDING_MS = 3000; // the click on Start, until the ticket is in Doing, its agent at work
const OPENING_MS = 3200; // the click on its row, until the end of its timeline shows
const FINDING_MS = 1400;
const REQUEST_MS = 2600; // the refused command, until the click on Allow
const CHECKED_MS = 1300;
const PR_MS = 600;
const SUMMARY_MS = 1100;
const CHECKS_MS = 2600; // the pointer over the pull request, until the click on Approve and merge
const MERGE_MS = 3400; // the click, until the ticket closed
const HOLD_MS = 1300; // on the last frame, the ticket merged
const ASIDE = { x: 624, y: 250 }; // where the pointer waits while the timeline fills: beside it, hovering nothing
const OFF_THE_LIST = { x: 300, y: 22 }; // where it waits while the ticket merges: by the name of the app, over no row
const MERGE_TIMEOUT_MS = 20_000;
const SUMMARY_ENTRY = '.timeline .entry.kind-summary.framed';
const SUMMARY_TOP = 8; // from the top of the window, once the owner went up to it
const BAR = '.quick-add textarea';
const KEY_MS = 32; // a line typed in a hurry

const out = resolve(Bun.argv[2] ?? OUT);
const url = await startDemo(DEMO);
try {
  const stage = openStage(demoHome(DEMO), url, FILM);
  await stage.setTheScene();
  const seconds = await inFilmStudio(url, VIEW, SCALE, async (studio) => {
    await visit(studio, `/a/${APP}`, { scale: SCALE });
    await arrange(studio, DRESSING);
    await arrange(studio, `document.querySelector('${BAR}').focus()`); // the film starts as the owner types
    await rest(500);
    return develop(await shoot(studio, 'jpeg', () => scene(studio, stage)), out);
  });
  console.log(`${out}: ${seconds.toFixed(1)} s`);
} finally {
  await stopDemo(DEMO);
}

async function scene(studio: Studio, stage: Stage): Promise<void> {
  const id = await addTicket(studio, stage);
  await openTicket(studio, id);
  await work(stage, studio, id);
  await allowCommand(studio, stage, id);
  await handOver(studio, stage, id);
  await approve(studio, id);
}

// A line typed in a hurry in the bar of the app, an agent picked, and the button of the bar sends the ticket: it
// waits in Todo while a model rewrites it into a short title, and lands in Doing as its agent takes it.
async function addTicket(studio: Studio, stage: Stage): Promise<string> {
  await rest(400);
  await type(studio, TYPED, KEY_MS);
  await rest(200);
  await click(studio, { css: '.quick-add .controls button', text: 'No agent' });
  await rest(300);
  await click(studio, { css: '.presets .preset', text: 'Opus High' });
  await rest(150);
  await click(studio, { css: '.quick-add button[type="submit"]', text: 'Start' });
  return beat('landing', LANDING_MS, async () => {
    const id = await stage.newTicket();
    await waitFor(studio, rowIn('doing', id));
    stage.nameSession(id);
    return id;
  });
}

// Its page, down to the end of the timeline, which it follows from there.
async function openTicket(studio: Studio, id: string): Promise<void> {
  await beat('opening', OPENING_MS, async () => {
    await click(studio, rowIn('doing', id));
    await waitFor(studio, '.timeline .divider');
    await scroll(studio, await distanceToEnd(studio));
  });
}

// The timeline fills by itself: what the agent found, the cause, the fix.
async function work(stage: Stage, studio: Studio, id: string): Promise<void> {
  for (const entry of FINDINGS) await beat('finding', FINDING_MS, () => log(studio, stage, id, entry));
}

// Auto mode refuses the agent a command: explained in plain words, allowed in one click.
async function allowCommand(studio: Studio, stage: Stage, id: string): Promise<void> {
  await beat('request', REQUEST_MS, async () => {
    stage.askToRun(id, REQUEST);
    await waitFor(studio, '.timeline .entry.framed .steps');
  });
  await click(studio, { css: '.timeline .entry.framed button', text: 'Allow' });
}

// The agent carries on, opens its pull request and hands its work over: the owner goes up to the top of the summary,
// and over the link to the pull request, which shows where its checks stand.
async function handOver(studio: Studio, stage: Stage, id: string): Promise<void> {
  await beat('checked', CHECKED_MS, () => log(studio, stage, id, CHECKED));
  await beat('pull request', PR_MS, () => stage.openPr(id));
  await beat('summary', SUMMARY_MS, async () => {
    stage.handOver(id);
    await waitFor(studio, SUMMARY_ENTRY);
  });
  await scroll(studio, (await topOf(studio, SUMMARY_ENTRY)) - SUMMARY_TOP, 500);
  await rest(200);
  await beat('checks', CHECKS_MS, async () => {
    await point(studio, { css: `${SUMMARY_ENTRY} a`, text: SUMMARY.prLabel });
    await waitFor(studio, { css: '.pr-tip', text: 'CI passing' });
  });
}

// Approve and merge: back on the list, Stripbay merges the pull request and the ticket closes.
async function approve(studio: Studio, id: string): Promise<void> {
  await click(studio, { css: `${SUMMARY_ENTRY} button`, text: 'Approve & merge' });
  await beat('merge', MERGE_MS, async () => {
    await glide(studio, OFF_THE_LIST);
    await waitFor(studio, rowIn('closed', id), MERGE_TIMEOUT_MS);
  });
  await rest(HOLD_MS);
}

// What the agent writes, once the page shows it, the pointer aside meanwhile.
async function log(studio: Studio, stage: Stage, id: string, entry: Entry): Promise<void> {
  stage.log(id, entry);
  await glide(studio, ASIDE);
  await waitFor(studio, { css: '.timeline .entry', text: entry.title });
}

// A beat of the film lasts its time, however long the server takes to show what the scene waits for (it reads the
// database every 700 ms): two films of the same scene have the same length.
async function beat<T>(name: string, ms: number, work: () => Promise<T>): Promise<T> {
  const end = performance.now() + ms;
  const result = await work();
  const left = end - performance.now();
  if (left < 0) console.warn(`The ${name} beat ran ${Math.round(-left)} ms over its ${ms} ms`);
  await rest(Math.max(0, left));
  return result;
}

async function distanceToEnd(studio: Studio): Promise<number> {
  const script = 'document.documentElement.scrollHeight - innerHeight - scrollY';
  return Math.ceil(z.number().parse(await evaluate(studio.page, script)));
}
