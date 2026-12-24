import type { LaunchFilmOf } from '../../launch-films';
import { boxOf, click, glide, pass, point, rowIn, startClock, type, waitFor } from '../../readme/studio';
import type { Desk } from '../desk';
import { openFocusCast, type FocusCast } from './focus-cast';
import {
  ACCENTS,
  ANSWER,
  APP_STORE_REVIEWS,
  DELETE_ENTRY,
  EMOJI,
  PHOTOS,
  QUESTION,
  RELEASE_NOTES,
  SHARE_LOGO,
  TRIAL,
  WEEKLY_EMAIL,
} from './focus-tickets';

// The film `focus`: the list of an app with dozens of tickets, which move by themselves as their agents take them and
// hand them over. One agent asks a question: its ticket alone turns orange, the owner answers it beside the list, and
// it goes back to work while the others go on.
//
// The window is as wide as the one of a large screen: a ticket opens beside the list there (web/src/app/place.ts), and
// the list never leaves.

const SAID = {
  dozens: 'I give Claude agents <b>dozens of tasks</b>',
  move: 'The agents <b>move the tickets</b> themselves',
  asks: 'One agent has a <b>question</b> for me',
  answer: 'I answer in <b>three words</b>',
  back: '<b>Opus 5.6</b> goes back to work',
  others: 'The other agents <b>keep working</b>',
};

const APP_SCALE = 0.535; // the largest that gives a ticket its place beside the list
const LIST = { width: 496, height: 234, margin: 8 }; // what the camera shows of the list, in pixels of the desk
const CLOSE = 3; // the closest it goes
const OUT_OF_THE_WINDOW = { x: 1010, y: 770 }; // where the pointer waits, over nothing
const PLACE = '.place';
const ANSWER_BUTTON = { css: `${PLACE} .banner button`, text: 'Answer' };

type At = (ms: number) => Promise<void>;

export const focus: LaunchFilmOf = async (url, home) => {
  const cast = await openFocusCast(home, url);
  return {
    opensOn: '/a/storm',
    appScale: APP_SCALE,
    prepare: (desk) => desk.caption(SAID.dozens),
    async scene(desk) {
      const at = startClock(desk.studio);
      await at(1200);
      await closeToTheList(desk);
      await agentsMoveTickets(desk, cast, at);
      await oneAsks(desk, cast, at);
      await answerIt(desk, cast);
      await othersGoOn(desk, cast);
      await desk.signOff();
    },
  };
};

// Two moves at a time: a row leaves Doing for In review while one is merged, then another while one comes to Doing.
async function agentsMoveTickets(desk: Desk, cast: FocusCast, at: At): Promise<void> {
  await at(2500);
  cast.handsOver(PHOTOS, 'Photos keep the side they were taken on');
  await cast.merges(EMOJI);
  await desk.caption(SAID.move);
  await at(5400);
  cast.handsOver(RELEASE_NOTES, 'The release notes of 2.5 are ready to read');
  cast.takes(DELETE_ENTRY);
}

// Blocked opens among the other groups, and the ticket lands in it.
async function oneAsks(desk: Desk, cast: FocusCast, at: At): Promise<void> {
  const { studio } = desk;
  const row = rowIn('blocked', cast.idOf(TRIAL));
  await at(8000);
  cast.asks(TRIAL, QUESTION);
  await waitFor(studio, 'section[data-group="blocked"]');
  await desk.caption(SAID.asks);
  await waitFor(studio, row);
  await pass(studio, 1500);
  await click(studio, row);
}

// The ticket is open beside the list. Its agent hears the answer, and takes it back. The list plays one change at a
// time: what the others do as the owner answers has the ticket fly back to Doing once the camera sees the list again.
async function answerIt(desk: Desk, cast: FocusCast): Promise<void> {
  const { studio } = desk;
  await waitFor(studio, `${PLACE} .banner textarea`);
  await desk.zoomOn([`${PLACE} h1`, `${PLACE} .banner`], { most: CLOSE, margin: 20 });
  await desk.caption(SAID.answer);
  await click(studio, `${PLACE} .banner textarea`);
  await type(studio, ANSWER, 60);
  await point(studio, ANSWER_BUTTON);
  cast.handsOver(APP_STORE_REVIEWS, 'Half of the reviews ask for a backup');
  cast.takes(SHARE_LOGO);
  await Promise.all([click(studio, ANSWER_BUTTON), cast.takesOnceAnswered(TRIAL)]);
  await desk.caption(SAID.back);
  await glide(studio, OUT_OF_THE_WINDOW);
  await waitFor(studio, { css: `${PLACE} .banner`, text: 'In progress' });
  await pass(studio, 600);
  await desk.zoomOut();
  await waitFor(studio, rowIn('doing', cast.idOf(TRIAL)));
  await pass(studio, 500);
}

async function othersGoOn(desk: Desk, cast: FocusCast): Promise<void> {
  const { studio } = desk;
  await desk.caption(SAID.others);
  await closeToTheList(desk);
  await pass(studio, 300);
  cast.handsOver(ACCENTS, 'Search finds a word with or without its accents');
  cast.takes(WEEKLY_EMAIL);
  await pass(studio, 2300);
  cast.handsOver(DELETE_ENTRY, 'An entry is deleted once confirmed');
  await pass(studio, 1700);
}

// The start of the rows (status, title, tags), from the first group down.
async function closeToTheList(desk: Desk): Promise<void> {
  const { x, y } = await boxOf(desk.studio, 'section[data-group="review"]');
  const { margin, ...size } = LIST;
  await desk.zoomOn({ x, y, ...size }, { most: CLOSE, margin });
}
