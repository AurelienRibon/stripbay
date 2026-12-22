import type { LaunchFilmOf } from '../../launch-films';
import { boxOf, click, glide, pass, rowIn, waitFor, type Point, type Rect, type Studio } from '../../readme/studio';
import type { Desk } from '../desk';
import { openStage, type Stage, type Story } from '../stage';

// The owner says what is on his mind, out of order, with a slip he corrects, and Stripbay makes a clear ticket of it:
// a bug of Craftly, the marketplace of handmade goods of the demo.

// In two breaths, each short enough for the two lines the words have on screen.
const SAID = [
  'Ok so a photo in a review shows up sideways on the product page, um, and in the thumbnails too.',
  'Only photos from a computer, no wait, from a phone. Just show them the right way up.',
];

const CAPTIONS = {
  talk: 'I <b>talk</b> to add a ticket',
  agent: 'I give it to <b>Opus 5.6</b>',
  rewrite: '<b>Sonnet 5.6</b> writes the ticket',
  ticket: 'This is the <b>ticket</b>',
};

const STORY: Story = {
  app: 'craftly',
  closedBefore: [{ id: 'CRAFT-2', status: 'dropped' }],
  mergedOnGitHub: { ticketId: 'CRAFT-1', url: 'https://github.com/craftly/api/pull/88' },
  typed: SAID.join(' '),
  // As the prompt of the rewrite asks (src/llm/rewriter.ts): the outcome in the title, every detail in the body, and
  // only the corrected half of the slip.
  rewrite: {
    title: 'Show review photos the right way up',
    body: [
      'Photos in reviews show up sideways:',
      '',
      '- on the product page',
      '- in the thumbnails',
      '',
      'Only photos taken with a phone.',
    ].join('\n'),
    type: 'bug',
    priority: 'normal',
    slug: 'review-photo-orientation',
    tags: [],
  },
  sessionName: 'craftly-review-photos',
  delivery: null,
};

const APP_SCALE = 0.95; // the page of a ticket has its two columns: its description right under its title
const MS_PER_WORD = 170;
const BAR = '.quick-add';
const MICROPHONE = `${BAR} .dictate`;
const TITLE = '#ticket-header h1';
const AGENT_CARD = '.session';
const BETWEEN_COLUMNS = { x: 881, y: 560 }; // of the page of a ticket, over nothing

// The server gives an agent 30 s to start (src/claude/launcher.ts), about 3 s of a film rendered frame by frame. So it
// starts while the ticket is read, and the page hears of it after: until then, what it asks the server waits. The first
// words of the agent stay out of the film: they would come while its banner unfolds, and make it blink.
const HOLD_NEWS = `{
  const ask = window.fetch;
  const told = new Promise((tell) => (window.tellNews = tell));
  window.fetch = async (input, init) => {
    await told;
    if (String(input).endsWith('/activity')) return new Promise(() => {});
    return ask(input, { ...init, signal: undefined }); // its time to answer ran out meanwhile
  };
}`;
const TELL_NEWS = 'window.tellNews()';

export const dictate: LaunchFilmOf = async (url, home) => {
  const stage = openStage(home, url, STORY);
  await stage.setTheScene();
  stage.hold('rewrite');
  stage.hold('launch');
  return {
    opensOn: `/a/${STORY.app}`,
    appScale: APP_SCALE,
    prepare: (desk) => desk.caption(CAPTIONS.talk),
    scene: (desk) => dictatedTicket(desk, stage),
  };
};

async function dictatedTicket(desk: Desk, stage: Stage): Promise<void> {
  const { studio } = desk;
  await pass(studio, 800);
  await dictateInBar(desk);
  await startWithOpus(desk);
  const id = await stage.newTicket();
  await rewriteInList(desk, stage, rowIn('todo', id));
  await click(studio, rowIn('todo', id));
  await waitFor(studio, { css: TITLE, text: STORY.rewrite.title });
  await desk.inApp(HOLD_NEWS);
  stage.release('launch');
  await readTicket(desk);
  stage.nameSession(id);
  await desk.inApp(TELL_NEWS);
  await waitFor(studio, AGENT_CARD);
  await pass(studio, 600);
  await desk.signOff();
}

// The camera frames the bar and the list under it, and stays there until the ticket is written: what is said goes from
// the bar to the list, and turns into a title.
async function dictateInBar(desk: Desk): Promise<void> {
  const { studio } = desk;
  await desk.zoomOn(await barAndList(studio), { wait: false });
  await pass(studio, 550);
  const underTheMicrophone = await besideTheFilters(studio);
  await click(studio, MICROPHONE);
  await glide(studio, underTheMicrophone);
  for (const breath of SAID) {
    await desk.speak(breath, MICROPHONE, MS_PER_WORD);
    await pass(studio, 200);
  }
  await click(studio, MICROPHONE);
  await glide(studio, underTheMicrophone);
  await waitFor(studio, `${BAR}.stacked`);
  await pass(studio, 700); // what was said stays on screen under what was written down
}

async function startWithOpus({ caption, studio }: Desk): Promise<void> {
  await caption(CAPTIONS.agent);
  await click(studio, { css: `${BAR} .controls button`, text: 'No agent' });
  await pass(studio, 250);
  await click(studio, { css: '.presets .preset', text: 'Opus High' });
  await pass(studio, 100);
  await click(studio, { css: `${BAR} button[type="submit"]`, text: 'Start' });
}

// The title of the ticket is what was said, until the model wrote it.
async function rewriteInList(desk: Desk, stage: Stage, row: string): Promise<void> {
  const { studio } = desk;
  await desk.caption(CAPTIONS.rewrite);
  await waitFor(studio, row);
  const title = await boxOf(studio, row);
  await glide(studio, { x: title.x + 180, y: title.y + 130 });
  await pass(studio, 500);
  stage.release('rewrite');
  await waitFor(studio, { css: row, text: STORY.rewrite.title });
  await pass(studio, 600);
}

async function readTicket(desk: Desk): Promise<void> {
  const { studio } = desk;
  await desk.caption(CAPTIONS.ticket);
  await desk.zoomOut({ wait: false });
  await glide(studio, BETWEEN_COLUMNS);
  await pass(studio, 800);
  await desk.zoomOn(await titleAndDescription(studio), { most: 2.5, margin: 0 });
  await pass(studio, 2300);
}

// The bar, with the room under it for the card of the agent picker and for the ticket that lands in the list. From a
// little lower than the bar: the name of the app over it stays out of the picture.
async function barAndList(studio: Studio): Promise<Rect> {
  const bar = await boxOf(studio, BAR);
  return { ...bar, y: bar.y + 10, height: 384 };
}

// The words of the ticket, as big as they fit without what stands around them: the sidebar, the line over the title,
// the timeline and the agent.
async function titleAndDescription(studio: Studio): Promise<Rect> {
  const title = await boxOf(studio, TITLE);
  return { x: title.x - 24, y: title.y - 8, width: 512, height: 249 };
}

// Under the microphone, on the line of the filters: over nothing, also once the bar grew down to there.
async function besideTheFilters(studio: Studio): Promise<Point> {
  const microphone = await boxOf(studio, MICROPHONE);
  const filters = await boxOf(studio, '.filters');
  return { x: microphone.x - 30, y: filters.y + filters.height / 2 };
}
