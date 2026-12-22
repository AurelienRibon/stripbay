import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Mockups of Stripbay itself, for the demo tickets of its own app: its pages on a 2,560 px window, a ticket with the
// whole review of its pull request, a run of its CLA workflow. Drawn in its look: tint, brand yellow, its fonts.

type Layout = 'today' | 'centered' | 'beside' | 'placed';
type RowStatus = 'review' | 'blocked' | 'doing' | 'todo' | 'backlog';
type TagName = keyof typeof TAG_COLORS;

interface ListRow {
  id: string;
  status: RowStatus;
  title: string;
  tags: TagName[];
  age: string;
}

interface ListGroup {
  name: string;
  rows: ListRow[];
}

// The three layouts the agent offered for a ticket on a 2,560 px window, with the picker of its preview.
export function wideVariants(): string {
  const thumb = (layout: Layout, title: string, note: string, pick = false) =>
    `<figure><div class="thumb"><div class="scaled">${page(layout)}</div></div>
      <figcaption><b>${title}</b>${pick ? '<em>My pick</em>' : ''}<span>${note}</span></figcaption></figure>`;
  const option = (letter: string, name: string, on = false) =>
    `<div class="option${on ? ' on' : ''}"><i></i><b>${letter}</b> ${name}</div>`;
  return `${head()}<body class="sheet"><div class="thumbs">
    ${thumb('beside', 'A. Tickets beside', 'The tickets of its app on the left, list and ticket in the same frame', true)}
    ${thumb('centered', 'B. Centered', 'Nothing else: the left edge shifts by 170 px from the list')}
    ${thumb('today', 'C. Today', 'Everything on the left, 1,048 px empty')}
    <div class="picker"><b>Layout on wide windows</b><span class="muted">From 1,892 px. Below, the three are the same.</span>
      ${option('A', 'Tickets beside', true)}${option('B', 'Centered')}${option('C', 'Today')}</div></div></body>`;
}

// The list of an app at 2,560 px, the ticket clicked in it open on its right.
export function widePlaced(): string {
  return `${head()}<body>${page('placed')}</body>`;
}

// A ticket whose pull request has a red CI and a review: the whole review and its thread in the timeline.
export function prReviewTimeline(): string {
  const entry = (kind: string, title: string, meta: string, extra = '') =>
    `<div class="entry"><span class="mark ${kind}"></span><div><div class="meta"><b class="${kind}">${cap(kind)}</b> ${meta}</div>
      <div class="entry-title">${title}</div>${extra}</div></div>`;
  const system = (text: string, meta: string) =>
    `<div class="system"><span class="mark"></span>${text} <span class="muted">${meta}</span></div>`;
  const thread = `<div class="whole-review"><p>The quote is kept, but it is not refreshed when the new address changes the
    shipping zone.</p><div class="thread"><span class="mono">[t1] src/checkout/quote.ts:42</span>
    <p><b>copilot-pull-request-reviewer</b> <code>keepQuote</code> ignores the zone of the new address.</p></div></div>`;
  return `${head()}<body><div class="page" style="width:1440px;height:1000px">${sidebar('craftly')}
  <main style="left:284px;width:760px">
    ${ticketBar('back', '#8f6ae8', 'Craftly', 'CRAFT-3')}
    <h1>Checkout: the shipping cost disappears when the address changes</h1>
    <div class="chips">${chip('doing', 'Doing')}${chip('', 'Bug')}${chip('', 'Normal')}${tag('checkout')}</div>
    <h3 class="section">Timeline <span class="muted">7 entries</span></h3>
    ${system('Created by you', 'yesterday')}
    ${system('Session <b>craftly-checkout</b> <code>fix/shipping-quote</code>', '')}
    ${entry('progress', 'Reproduced: changing the postcode clears the shipping line', 'Agent · 20 h ago')}
    ${entry('problem', "The shipping quote request is cancelled by the address form's debounce", 'Agent · 12 h ago')}
    ${system('Linked PR #92 by an agent', '3 h ago')}
    ${system('PR #92: CI failed on 4f2a9c1: e2e / checkout', 'just now')}
    <div class="file">End of the log of e2e / checkout</div>
    ${system('PR #92: review from copilot-pull-request-reviewer (commented, 1 comment)', 'just now')}
    ${thread}
  </main>
  <aside style="left:1092px;width:310px">${agentCard('craftly-checkout', 'Opus 5.6', 'Max effort', 'fix/shipping-quote', '#92 Keep the shipping quote when the address changes', 'Draft · CI failed', true)}</aside>
  </div></body>`;
}

// The first run of the CLA workflow that started, on the pull request of the ticket.
export function claRun(): string {
  const lines = [
    '<span class="prompt">$</span> gh run view 48520843554',
    '',
    '<span class="ok">✓</span> <b>bay-6-cla-workflow-startup CLA</b> · 48520843554',
    'Triggered via pull_request_target about 1 minute ago',
    '',
    '<b>JOBS</b>',
    '<span class="ok">✓</span> cla in 3s',
    '',
    `<span class="prompt">$</span> gh pr view 279 --json comments --jq '.comments | length'`,
    '0',
  ];
  return `<meta charset="utf-8"><style>${FONTS}
  body{margin:0;background:#101314;color:#d9dfe1;font:16px/1.6 GeistMono,ui-monospace,monospace;padding:24px 30px}
  .prompt{color:#8a9497}.ok{color:#3fb950}b{color:#fff}</style><pre>${lines.join('\n')}</pre>`;
}

// What an agent reads from `stripbay claim` on a ticket whose pull request has a red CI and a review, then resolves.
export const AGENT_VIEW_TXT = `$ stripbay claim CRAFT-3        (an agent that worked on CRAFT-3 starts listening again)
CRAFT-3 pull requests now:
    pr: #92 draft · CI failing · 1 thread to resolve · https://github.com/craftly/web/pull/92
        [t1] src/checkout/quote.ts:42
          copilot-pull-request-reviewer: \`keepQuote\` ignores the zone of the new address.
    → A red CI, a conflict, a thread to resolve: yours to handle. Fix on the branch of the PR and push, then stripbay resolve <thread>... "<reply>". stripbay show <id> has the timeline.
CRAFT-3: PR #92: CI failed on 4f2a9c1: e2e / checkout (https://github.com/craftly/web/actions/runs/7731/job/21544)
    artifact: ci-e2e-checkout-4f2a9c1.txt (file) "End of the log of e2e / checkout" → /tmp/stripbay-preview-bay-4/artifacts/CRAFT-3/134-ci-e2e-checkout-4f2a9c1.txt
    → The end of the log of each failed job is attached. Fix the cause on the branch of the PR and push.
    → A job that only reports another failure: skip it. A flake unrelated to your diff: gh run rerun <run> --failed once, stripbay ask if it fails again.
CRAFT-3: PR #92: review from copilot-pull-request-reviewer (commented, 1 comment): The quote is kept, but it is not refreshed when the new address changes the shipping zone. (https://github.com/craftly/web/pull/92#pullrequestreview-1)
    The quote is kept, but it is not refreshed when the new address changes the shipping zone.

    [t1] src/checkout/quote.ts:42
      copilot-pull-request-reviewer: \`keepQuote\` ignores the zone of the new address.
    → Each point is a hypothesis: check it against the code. Fix what is right the simplest way, decline hypothetical edge cases and speculative abstractions. Commit and push.
    → Then stripbay resolve <thread>... "<two sentences at most, in English: what you did, or why not>": Stripbay signs the reply, gives none to a bot, and resolves the threads.
    → A real design disagreement with a colleague: leave the thread open, stripbay ask the owner.

$ stripbay resolve t1 "Refreshed the quote when the zone changes, in 4f2a9c1."
t1 resolved on PR #92, no reply to an app
`;

// The report the agent attached to its question: the answers it proposes, the numbers behind them, the split.
export const PR_REPORT_HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Pull requests handled by Stripbay</title>
<style>body{font:16px/1.6 Georgia,serif;max-width:780px;margin:48px auto;padding:0 24px;color:#222}
h1{font-size:30px;line-height:1.2}h2{margin-top:34px}table{border-collapse:collapse;width:100%;margin:18px 0;font:14px/1.45 system-ui}
td,th{padding:8px 10px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}code{font-size:13px}
.n{font:700 34px system-ui;color:#0c6f7e}.facts{display:flex;gap:28px;margin:18px 0;font:14px system-ui}.facts div{flex:1}
.note{background:#f4f7f8;padding:14px 18px;border-radius:8px;font:14px/1.5 system-ui}</style>
<h1>Pull requests handled by Stripbay: five questions, five proposed answers</h1>
<p>Drawn from the current code and the real history: 137 deliveries, 103 pull requests, 5 days. Nothing is coded. Each
answer is a recommendation, to validate or correct.</p>
<h2>1. The answers in one table</h2>
<table><tr><th>Question</th><th>Proposed answer</th><th>The fact behind it</th></tr>
<tr><td>Shape of the title and description</td><td>One option, <code>--pr "&lt;message&gt;"</code>: the first line is the title, the rest the description, like a commit message</td><td>105 tickets out of 107 have a single PR</td></tr>
<tr><td>Several PRs, several repos</td><td>No special case: <code>done</code> handles the PR of the branch it runs in</td><td>0 ticket on two repos, 5 PRs for several tickets</td></tr>
<tr><td><code>stripbay resolve</code></td><td>Yes. It replaces two <code>gh</code> calls per thread, and signs the reply</td><td>Reviews on one app only, but on almost every PR</td></tr>
<tr><td>When to clean up</td><td>At rest: ticket closed, PR merged, nothing for 10 minutes. The rule exists already to remove sessions</td><td>7 worktrees out of 10 in the Stripbay repo belong to closed tickets</td></tr>
<tr><td>Listening after <code>done</code></td><td>30 minutes of silence</td><td>24 instructions out of 25 arrive before 30 minutes, none between 30 minutes and 2 hours</td></tr>
<tr><td>Apps merged by hand</td><td>The same path, only the merge stays with the owner</td><td>The code already makes a single difference</td></tr></table>
<h2>2. Listening after done</h2>
<p>134 deliveries followed by a reaction of the owner. Only reactions with words (sent back, comment) need an agent
awake: an approval asks nothing more of it once the server cleans up.</p>
<div class="facts"><div><div class="n">24</div>instructions before 30 minutes</div><div><div class="n">0</div>between 30 minutes and 2 hours</div><div><div class="n">1</div>after 2 hours</div></div>
<p class="note">30 minutes of silence instead of 2 hours: about 69% fewer empty wake-ups (100 to 31, estimated), the same 24
instructions heard live. After that, Resume.</p>
<h2>3. The cleanup by the server</h2>
<table><tr><th>Guard</th><th>Behaviour</th></tr>
<tr><td>Modified or untracked files in the worktree</td><td>Nothing is deleted. One line in the timeline, once.</td></tr>
<tr><td>Local commits that never reached the PR</td><td>The same: branch and worktree kept. Never forced.</td></tr>
<tr><td>Dropped ticket</td><td>Worktree removed, branches kept (the closed PR can be reopened).</td></tr>
<tr><td>Preview still running</td><td>Stopped by the server: any process whose folder is in the worktree.</td></tr></table>
<h2>4. Points the ticket did not ask</h2>
<table><tr><th>Point</th><th>Proposal</th></tr>
<tr><td><code>stripbay fixing</code> is a fourth gesture</td><td>The server can deduce it: a "CI failed" or "not merged" line handed to a listening agent means it is on it. The command goes.</td></tr>
<tr><td>Who pushes and opens the PR</td><td>The <code>stripbay done</code> command, in the worktree of the agent: a refused push reaches it at once, and the ticket only goes to review once the PR exists.</td></tr></table>
<h2>5. The proposed split</h2>
<table><tr><th>#</th><th>Ticket</th><th>Schema</th></tr>
<tr><td>1</td><td><code>stripbay done</code> pushes and opens the PR</td><td>no</td></tr>
<tr><td>2</td><td>Reviews arrive whole, thread by thread</td><td>yes</td></tr>
<tr><td>3</td><td><code>stripbay resolve</code></td><td>no</td></tr>
<tr><td>4</td><td><code>claim</code> gives the state of things</td><td>no</td></tr>
<tr><td>5</td><td>Conflict announced early, red CI with its log</td><td>no</td></tr>
<tr><td>6</td><td>The server cleans up</td><td>no</td></tr>
<tr><td>7</td><td>30 minutes of listening, then the texts</td><td>no</td></tr></table></html>`;

const FONT_DIR = join(import.meta.dir, '../../site/fonts');
const FONTS = `@font-face{font-family:Grotesk;font-weight:100 900;src:url(${pathToFileURL(join(FONT_DIR, 'schibsted-grotesk-latin-wght-normal.woff2')).href})}
@font-face{font-family:GeistMono;font-weight:100 900;src:url(${pathToFileURL(join(FONT_DIR, 'geist-mono-latin-wght-normal.woff2')).href})}`;

const APPS: [string, string, string, number][] = [
  ['brickwise', 'Brickwise', '#14a3b8', 4],
  ['craftly', 'Craftly', '#8f6ae8', 2],
  ['deckbook', 'Deckbook', '#e05d8a', 4],
  ['luck', 'Luck', '#d4a017', 3],
  ['storm', 'STORM', '#5468ff', 6],
  ['stripbay', 'Stripbay', '#64748b', 4],
];

const STORM_GROUPS: ListGroup[] = [
  {
    name: 'In review',
    rows: [
      {
        id: 'STORM-3',
        status: 'review',
        title: 'The mood chart flickers when switching tabs on iPhone',
        tags: ['ios', 'charts'],
        age: '2 h ago',
      },
    ],
  },
  {
    name: 'Blocked',
    rows: [
      { id: 'STORM-4', status: 'blocked', title: 'Export the journal to PDF', tags: ['export'], age: '38 min ago' },
    ],
  },
  {
    name: 'Doing',
    rows: [
      {
        id: 'STORM-6',
        status: 'doing',
        title: 'Crash at launch on Android 15 after the 2.4.0 update',
        tags: ['android', 'crash'],
        age: '4 min ago',
      },
      {
        id: 'STORM-7',
        status: 'doing',
        title: "iOS widget: the quote of the day is still yesterday's",
        tags: ['ios', 'widget'],
        age: '41 min ago',
      },
    ],
  },
  {
    name: 'Todo',
    rows: [
      {
        id: 'STORM-5',
        status: 'todo',
        title: 'Streaks: show the longest streak on the profile screen',
        tags: ['profile'],
        age: '18 h ago',
      },
    ],
  },
  {
    name: 'Backlog',
    rows: [
      {
        id: 'STORM-1',
        status: 'backlog',
        title: 'Evening reminder based on the usual writing time',
        tags: [],
        age: '6 Dec',
      },
    ],
  },
];

const TAG_COLORS = {
  ios: 'background:#dbeafe;color:#1d4ed8',
  charts: 'background:#ffe4d6;color:#c2410c',
  export: 'background:#f3e8ff;color:#7e22ce',
  android: 'background:#dcfce7;color:#15803d',
  crash: 'background:#fef3c7;color:#b45309',
  widget: 'background:#e0f2fe;color:#0369a1',
  profile: 'background:#fce7f3;color:#be185d',
  checkout: 'background:#ede9fe;color:#6d28d9',
} satisfies Record<string, string>;

// A page of the demo at 2,560 × 1,440: the sidebar, then the list of STORM, its ticket STORM-3, or both.
function page(layout: Layout): string {
  const ticketLeft = { today: 284, centered: 788, beside: 962, placed: 0 }[layout];
  const parts =
    layout === 'placed'
      ? [list(284, true), place(1468)]
      : [
          layout === 'beside' ? ticketsColumn(618) : '',
          `<main style="left:${ticketLeft}px;width:820px">${ticketBody('back')}</main>`,
          `<aside style="left:${ticketLeft + 868}px;width:360px">${storyAgent()}</aside>`,
          layout === 'today' ? '<div class="empty" style="left:1512px"><span>1,048 px empty</span></div>' : '',
        ];
  return `<div class="page">${sidebar('storm')}${parts.join('')}</div>`;
}

function head(): string {
  return `<meta charset="utf-8"><style>${FONTS}${STYLE}</style>`;
}

function sidebar(active: string): string {
  const nav = ['Overview', 'Agents', 'Journal', 'Settings']
    .map((name) => `<div class="nav">${name}${name === 'Overview' ? '<span class="count">8</span>' : ''}</div>`)
    .join('');
  const apps = APPS.map(
    ([key, name, color, count]) =>
      `<div class="nav${key === active ? ' on' : ''}"><span><i class="dot" style="background:${color}"></i>${name}</span><span class="n">${count}</span></div>`,
  ).join('');
  return `<nav class="side"><div class="brand"><span class="logo"><i></i><i></i></span>Stripbay</div>
    <div class="search">Search tickets</div><div class="nav">New ticket</div>${nav}<div class="apps">Apps</div>${apps}</nav>`;
}

// The list of STORM, 1,160 px wide, with its right column of pins and last moves unless a ticket takes its place.
function list(left: number, selected: boolean): string {
  const groups = STORM_GROUPS.map(
    (group) => `<div class="group"><b>${group.name}</b> <span class="muted">${group.rows.length}</span></div>
      ${group.rows.map((row) => listRow(row, selected && row.id === 'STORM-3')).join('')}`,
  ).join('');
  const column = selected
    ? ''
    : `<aside style="left:${left + 1208}px;width:360px"><div class="label">Pinned</div><div class="pins"><i></i><i></i><i></i></div>
       <div class="label">Your last moves</div>${bars([260, 220, 290, 240, 200])}</aside>`;
  return `<main style="left:${left}px;width:1160px"><div class="title-row"><h1><i class="dot" style="background:#5468ff"></i>STORM</h1>
    <span class="muted">6 open · <span class="review">1 in review</span> · <span class="blocked">2 need you</span></span></div>
    <div class="add">Add a ticket: type it, press Enter</div>
    <div class="tabs"><span class="on">All</span><span>Bugs</span><span>Features</span><span>Ideas</span><span>Chores</span></div>
    ${groups}<div class="group"><b>Closed</b> <span class="muted">1</span></div></main>${column}`;
}

function listRow(row: ListRow, selected: boolean): string {
  const tags = row.tags.map(tag).join('');
  return `<div class="row${selected ? ' selected' : ''}"><span class="pri"><i></i><i></i><i></i></span><span class="mono id">${row.id}</span>
    <span class="st ${row.status}"></span><span class="row-title">${row.title}</span>${tags}<span class="grow"></span><span class="muted">${row.age}</span></div>`;
}

// The ticket open on the right of the list, on two columns: the ticket, then its agent.
function place(left: number): string {
  return `<section class="place" style="left:${left}px"><main style="left:25px;width:690px">${ticketBody('close')}</main>
    <aside style="left:764px;width:290px">${storyAgent()}</aside></section>`;
}

// The tickets of the app on the left of the ticket, in the groups of the list (variant A).
function ticketsColumn(left: number): string {
  const groups = STORM_GROUPS.map(
    (group) =>
      `<div class="mini-group">${group.name}</div>${group.rows
        .map(
          (row) =>
            `<div class="mini${row.id === 'STORM-3' ? ' selected' : ''}"><span class="st ${row.status}"></span><div><div class="mini-title">${row.title}</div>
          <span class="mono muted">${row.id}</span> <span class="muted">${row.age}</span></div></div>`,
        )
        .join('')}`,
  ).join('');
  return `<aside style="left:${left}px;width:300px"><div class="label">Tickets <span class="muted">6</span></div>${groups}</aside>`;
}

function ticketBody(bar: 'back' | 'close'): string {
  return `${ticketBar(bar, '#5468ff', 'STORM', 'STORM-3')}
    <h1>The mood chart flickers when switching tabs on iPhone</h1>
    <div class="chips">${chip('review', 'In review')}${chip('', 'Bug')}${chip('', 'High')}${tag('ios')}${tag('charts')}</div>
    <div class="frame"><div class="frame-head"><span class="review">Ready for your review</span><span class="muted">2 h ago</span></div>
      <b>The mood chart no longer flickers when switching tabs</b>
      <p><b>What changes</b>: the entry animation only plays the first time, tab switches are instant.</p>
      <p><b>Verified</b>:</p><ul><li>iPhone 13 and iPhone SE in a Release build</li><li>Pixel 7 on Android 15</li><li>component tests: 12/12</li></ul>
      <p><b>Risk</b>: low, <code>MoodChart</code> is only used on the Mood screen.</p>
      <div class="answer"><span class="muted">Approve it as is, or tell the agent what to do next.</span><span class="approve">Approve</span></div></div>
    <h3 class="section">Timeline <span class="muted">6 entries</span></h3>
    <div class="system"><span class="mark"></span>Created by you <span class="muted">2 days ago</span></div>
    <div class="entry"><span class="mark progress"></span><div><div class="meta"><b class="progress">Progress</b> Agent · 2 days ago</div>
      <div class="entry-title">Reproduced on iPhone 13 in a Release build</div></div></div>
    <div class="entry"><span class="mark problem"></span><div><div class="meta"><b class="problem">Problem</b> Agent · 2 days ago</div>
      <div class="entry-title">The tab transition replays the entry animation on every re-render</div></div></div>
    <div class="entry"><span class="mark decision"></span><div><div class="meta"><b class="decision">Decision</b> Agent · 2 days ago</div>
      <div class="entry-title">No entry animation once the chart has been shown</div></div></div>
    <div class="entry"><span class="mark progress"></span><div><div class="meta"><b class="progress">Solution</b> Agent · 1 day ago</div>
      <div class="entry-title">The chart keeps its points from one tab to the next</div></div></div>`;
}

function ticketBar(bar: 'back' | 'close', color: string, app: string, id: string): string {
  const button = bar === 'back' ? '← Back <kbd>Esc</kbd>' : '✕ Close <kbd>Esc</kbd>';
  const crumb =
    bar === 'back' ? `<i class="dot" style="background:${color}"></i>${app} <span class="muted">/</span> ` : '';
  const right = bar === 'back' ? 'Latest' : 'Open ticket ↗';
  return `<div class="bar"><span class="btn">${button}</span><span>${crumb}<span class="mono muted">${id}</span></span>
    <span class="grow"></span><span class="muted">${right}</span></div>`;
}

function storyAgent(): string {
  return agentCard(
    'storm-chart-flicker',
    'Opus 5.6',
    'X-High effort',
    'fix/mood-chart-flicker',
    '#214 Keep the mood chart points between tabs',
    'Open · CI passing',
    false,
  );
}

function agentCard(
  name: string,
  model: string,
  effort: string,
  branch: string,
  pr: string,
  prState: string,
  failing: boolean,
): string {
  return `<div class="label">Agent</div><div class="card"><b>${name}</b><div><span class="model">${model}</span> <span class="muted">${effort}</span></div>
    <div class="muted"><i class="dot idle"></i>idle · last seen 2 h ago</div>
    <div class="actions">See conversation<br>Copy terminal command<br>Stop agent</div></div>
    <div class="label">Branch</div><div class="mono">${branch}</div>
    <div class="label">Pull requests</div><div>${pr}</div><div class="${failing ? 'blocked' : 'ok'}">${prState}</div>`;
}

function chip(kind: string, text: string): string {
  return `<span class="chip ${kind}">${text}</span>`;
}

function tag(name: TagName): string {
  return `<span class="tag" style="${TAG_COLORS[name]}">${name}</span>`;
}

function bars(widths: number[]): string {
  return widths.map((width) => `<div class="line" style="width:${width}px"></div>`).join('');
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const STYLE = `*{box-sizing:border-box;margin:0;padding:0}
body{font:14px/1.45 Grotesk,system-ui,sans-serif;color:#141718;background:#f9fafa}
.mono,code,kbd{font-family:GeistMono,ui-monospace,monospace}code{font-size:12px;background:#eef0f1;border-radius:4px;padding:1px 5px}
.muted{color:#6d7679}.grow{flex:1}.review{color:#6d4fe0}.blocked{color:#c25a00}.ok{color:#1a7f47}
.page{position:relative;width:2560px;height:1440px;overflow:hidden;background:#f9fafa}
.page main,.page aside{position:absolute;top:24px}
.side{position:absolute;inset:0 auto 0 0;width:244px;background:oklch(0.3 0.055 219);color:#dce7eb;padding:24px 12px}
.brand{display:flex;align-items:center;gap:9px;height:32px;padding:0 6px;font-size:17px;font-weight:780;letter-spacing:-.025em;color:#fff}
.logo{width:24px;height:24px;border-radius:7px;background:#fdd500;display:grid;place-content:center;gap:3px}
.logo i{display:block;width:12px;height:3px;border-radius:2px;background:#141718}
.search{margin:16px 0 10px;height:32px;border-radius:8px;background:rgba(255,255,255,.08);color:#9fb3bb;padding:6px 12px}
.nav{display:flex;align-items:center;justify-content:space-between;height:33px;padding:0 8px;border-radius:7px}
.nav.on{background:#f9fafa;color:#141718;margin-right:-22px;padding-right:30px}.count{background:#fdd500;color:#141718;font-size:11px;border-radius:9px;padding:0 6px}
.n{color:#9fb3bb;font-size:13px}.apps{margin:22px 8px 6px;color:#9fb3bb;font-size:13px}
.dot{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:10px;vertical-align:-1px}.dot.idle{width:8px;height:8px;background:#1a7f47;margin-right:6px}
.title-row{display:flex;align-items:center;justify-content:space-between;height:32px}.page .title-row h1{margin:0}
h1{font-size:28px;font-weight:780;letter-spacing:-.025em;line-height:1.2}
.add{margin-top:24px;height:46px;border:1px solid #e1e5e6;border-radius:10px;background:#fff;color:#8a9497;padding:12px 14px}
.tabs{display:flex;gap:4px;margin:20px 0 10px}.tabs span{padding:5px 11px;border-radius:7px;color:#4d5659}.tabs .on{background:#fff;border:1px solid #e1e5e6;color:#141718}
.group{margin:24px 0 6px;font-size:15px}.row{display:flex;align-items:center;gap:12px;height:40px;padding:0 10px;border-radius:8px;font-size:15px}
.row.selected{background:#e8eefc}.id{width:70px;color:#6d7679;font-size:13px}.row-title{white-space:nowrap}
.pri{display:flex;align-items:flex-end;gap:2px;height:12px}.pri i{display:block;width:3px;background:#3d4547;border-radius:1px}
.pri i:nth-child(1){height:5px}.pri i:nth-child(2){height:8px}.pri i:nth-child(3){height:12px}
.st{display:inline-block;flex:none;width:14px;height:14px;border-radius:50%;border:2px solid #8a9497}
.st.review{border-color:#6d4fe0;background:radial-gradient(#6d4fe0 35%,transparent 40%)}.st.blocked{border-color:#c25a00;background:#c25a00}
.st.doing{border-color:#1a7f47;background:linear-gradient(90deg,#1a7f47 50%,transparent 50%)}.st.backlog{border-style:dashed}
.tag{font-size:13px;border-radius:7px;padding:1px 8px}
.label{color:#6d7679;font-size:13px;margin:22px 0 8px}.label:first-child{margin-top:4px}
.pins{display:flex;gap:10px}.pins i{width:104px;height:78px;border-radius:8px;background:#fff;border:1px solid #e1e5e6}
.line{height:10px;border-radius:5px;background:#e9eced;margin:12px 0}
.bar{display:flex;align-items:center;gap:14px;height:32px;font-size:14px}.btn{border:1px solid #e1e5e6;border-radius:8px;background:#fff;padding:4px 10px}
kbd{font-size:11px;border:1px solid #d5dadc;border-radius:4px;padding:0 4px;margin-left:4px;color:#6d7679}
.page main h1{margin:22px 0 12px}.chips{display:flex;gap:8px;flex-wrap:wrap}
.chip{border:1px solid #e1e5e6;border-radius:9px;padding:3px 11px;background:#fff}.chip.review{color:#6d4fe0;background:#f1edfd;border-color:#e4dcfb}
.chip.doing{color:#1a7f47;background:#e9f6ee;border-color:#cfe9da}
.frame{margin-top:24px;background:#f4f1fe;border:1px solid #dcd2fa;border-radius:12px;padding:16px 18px;line-height:1.6}
.frame-head{display:flex;justify-content:space-between;margin-bottom:6px;font-weight:600}.frame p{margin-top:4px}.frame ul{margin:2px 0 0 20px}
.answer{display:flex;justify-content:space-between;align-items:flex-end;margin-top:14px;background:#fff;border:1px solid #e1e5e6;border-radius:10px;padding:12px 12px 8px;height:84px}
.approve{background:#2f9e5b;color:#fff;border-radius:7px;padding:3px 12px;font-weight:600}
.section{font-size:20px;font-weight:600;margin:36px 0 12px}
.system{display:flex;align-items:center;gap:10px;color:#3d4547;margin:12px 0}
.mark{flex:none;width:12px;height:12px;border-radius:50%;border:2px solid #d5dadc;margin-right:6px}
.mark.progress{border-color:#1a7f47;background:#e9f6ee}.mark.problem{border-color:#d1435b;background:#fdecef}
.mark.decision{border-color:#0b7285;background:#e3f4f7}b.decision{color:#0b7285}
.entry{display:flex;gap:10px;margin:18px 0}.entry .mark{margin-top:5px}.meta{font-size:14px;color:#6d7679}
b.progress{color:#1a7f47}b.problem{color:#d1435b}.entry-title{font-size:16px;font-weight:600}
.file{margin:-4px 0 0 28px;display:inline-block;border:1px solid #e1e5e6;border-radius:8px;background:#fff;padding:10px 14px;color:#3d4547}
.whole-review{margin:-2px 0 0 28px}.whole-review>p{color:#3d4547;margin-bottom:8px}
.thread{border-left:3px solid #d5dadc;padding:6px 12px;background:#fff;border-radius:0 8px 8px 0}.thread p{margin-top:4px}
.card{border:1px solid #e1e5e6;border-radius:12px;background:#fff;padding:12px 14px;line-height:1.7}.model{color:#0b7285;font-weight:600}
.actions{border-top:1px solid #eef0f1;margin-top:8px;padding-top:8px;color:#3d4547}
.place{position:absolute;top:0;bottom:0;right:0;border-left:1px solid #e5e8e9}
.mini-group{color:#6d7679;font-size:13px;margin:16px 0 6px}.mini{display:flex;gap:10px;padding:6px 8px;border-radius:8px}
.mini .st{margin-top:3px}.mini.selected{background:#e8eefc}.mini-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:250px}
.empty{position:absolute;top:0;bottom:0;right:0;display:grid;place-items:center;background:repeating-linear-gradient(135deg,rgba(224,99,47,.06) 0 18px,transparent 18px 36px);border-left:3px dashed #e0632f}
.empty span{font-size:64px;font-weight:700;color:#e0632f}
.sheet{background:#fff;padding:22px 24px}.thumbs{display:grid;grid-template-columns:repeat(2,768px);gap:22px 24px}
.thumb{width:768px;height:432px;overflow:hidden;border:1px solid #dfe3e4;border-radius:8px}.scaled{transform:scale(.3);transform-origin:0 0}
.picker{align-self:start;display:flex;flex-direction:column;gap:10px;margin:40px auto 0;width:420px;border:1px solid #dfe3e4;border-radius:12px;padding:20px 22px;font-size:16px}
.picker>span{font-size:14px;margin:-6px 0 6px}.option{display:flex;align-items:center;gap:10px;height:40px;padding:0 12px;border:1px solid #e1e5e6;border-radius:9px}
.option i{width:16px;height:16px;border-radius:50%;border:2px solid #b8c0c3}.option.on{border-color:#141718}.option.on i{border:5px solid #141718}
figcaption{margin-top:10px;font-size:15px}figcaption span{display:block;color:#6d7679;font-size:14px}
figcaption em{font:700 10px system-ui;color:#c2410c;background:#ffe9dc;padding:2px 7px;border-radius:9px;margin-left:8px;letter-spacing:.04em;text-transform:uppercase;vertical-align:2px}`;
