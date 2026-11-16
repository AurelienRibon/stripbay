import { DocketError } from '../core/errors';

// The canonical documentation agents read: `docket help` prints everything, `docket help <command>` one entry.

interface HelpEntry {
  command: string;
  usage: string[];
  about: string;
  notes?: string[];
}

const INTRO = `docket: local ticket tracker shared by the owner (web UI) and Claude Code agents (this CLI).

Agent workflow
  docket claim STOIC-12             under a monitor: take the ticket, print it, then stay open and print what
                                    the owner does on it (comments, sends back, answers, approves) as he does
                                    it, from your first minute of work until it is closed
  docket next --claim               or reserve the most urgent todo ticket of this app, then docket claim it
  docket log STOIC-12 progress "Reproduced on iPhone 13" --attach shot.png::"before the fix"
  docket log STOIC-12 decision "Keep the v1 endpoint" --body "Two clients still call it."
  docket ask STOIC-12 "Drop Safari 15 support?"
                                    ticket becomes blocked until the owner answers
  docket done STOIC-12 "Fixed the chart switch glitch" --body-file summary.md --pr <pr-url>
                                    final summary; ticket goes to review, the owner closes it
Pull requests: never merge one yourself. When the owner approves a ticket, Docket merges its PRs (or the
owner does, in an app set to manual merge). A PR it cannot merge (conflict, red CI, draft, changes requested)
comes back through docket claim: fix it on its branch and push, Docket retries. So do a red CI and the
reviews and comments posted on the PR.
Journal the major steps (progress, problem, solution, decision), not every command you run.
Attach evidence: screenshots, videos, HTML reports (--attach copies the file), links (--link).

Conventions
  [app]: app key or prefix; when omitted, inferred from the current directory.
  <id>: ticket id, case-insensitive (stoic-12). Read commands accept --json.
  You act as an agent when CLAUDE_CODE_SESSION_ID is set (Claude Code sets it), else as the user.
  --body <md|-> | --body-file <path|-> markdown body, "-" reads stdin.
  --attach <path>[::<caption>]         copy a file into the ticket (repeatable).
  --link <url>[::<label>]              attach a link (repeatable).
  A value starting with "-" goes last, after the options and --:
                                       docket add loto -t chore -- "-50% load time"
  A ticket belongs to the session that claimed it, while it is in doing or that session listens on it:
  other sessions only comment on it.
  Types: bug feature idea chore. Priorities: urgent high normal low.
  Statuses: backlog todo doing blocked review done dropped.`;

const ENTRIES: HelpEntry[] = [
  {
    command: 'apps',
    usage: ['docket apps'],
    about: 'List apps with their open ticket counts, tags and paths.',
  },
  {
    command: 'app',
    usage: [
      'docket app add <key> --name <name> --prefix <P> [--color #hex] [--path <dir>]... [--private]',
      '           [--manual-merge] [--tag <t>]...',
      'docket app edit <key> [--key <key>] [--prefix <P>] [--name <name>] [--color #hex] [--path <dir>]...',
      '           [--private|--public] [--manual-merge|--auto-merge] [--tag <t>]...',
      '           [--rename-tag <tag>:<new name>]...',
    ],
    about: 'Register or edit an app. --path dirs are used to infer the app from the cwd.',
    notes: [
      'edit --path replaces the whole path list.',
      '--tag sets the only tags the tickets of the app may carry, each with a color of its own. edit --tag replaces',
      'the list (an empty value clears it): a tag left out comes off the tickets that carried it. --rename-tag',
      'renames one on its tickets too, it keeps its color.',
      'edit --prefix renames the tickets (STOIC-12 becomes ST-12), their former ids still find them. It waits until',
      'no agent listens on a ticket of the app.',
      '--private: the web UI leaves the app out while the owner hides private apps. The CLI shows it as usual.',
      '--manual-merge: the owner merges the pull requests on GitHub himself, and approves a ticket once they',
      'are merged. Default (--auto-merge): approving a ticket makes Docket merge its pull requests.',
      'Example: docket app add stoic --name STOIC --prefix STOIC --path ~/Dev/stoic',
    ],
  },
  {
    command: 'add',
    usage: [
      'docket add [app] "<title>" [-t bug|feature|idea|chore] [-p urgent|high|normal|low] [-s backlog|todo]',
      '           [--body <md> | --body-file <path|->] [--tag <t>]...',
    ],
    about: 'Create a ticket. Defaults: feature, normal, todo (ideas go to backlog).',
    notes: [
      '--tag takes the tags of the app only (docket apps lists them).',
      'Example: docket add "Chart flickers on resize" -t bug -p high --tag ui',
      'A title starting with "-": options first, then --: docket add loto -t chore -- "-50% load time"',
    ],
  },
  {
    command: 'list',
    usage: ['docket list [app] [-t <type>] [-s <status>[,<status>]] [--tag <t>] [--search <q>] [--all]'],
    about: 'List open tickets (not done/dropped) by priority, the most recent first. --all includes closed ones.',
    notes: ['Without [app] and outside any app path, lists every app.'],
  },
  {
    command: 'show',
    usage: ['docket show <id> [--events <N>|all]'],
    about: 'Print a ticket with its last 10 timeline events and artifact paths.',
  },
  {
    command: 'next',
    usage: ['docket next [app] [-t <type>] [--claim]'],
    about: 'Print the first todo ticket (priority, then oldest). --claim also moves it to doing for you, atomically.',
    notes: [
      'It does not listen: run docket claim on the ticket next.',
      'When none is left, lists the matching tickets that are blocked, in review or doing.',
    ],
  },
  {
    command: 'claim',
    usage: ['docket claim <id>... [--force] [--timeout <minutes>]'],
    about: 'Take the tickets for your session, then listen on them: what the owner does is printed as it comes.',
    notes: [
      'Run it under a monitor (Claude Code: the Monitor tool), each print is a notification. One claim for all',
      'your tickets: to add one, stop it and start it again with them all.',
      'A ticket new to your session moves to doing and is printed with its timeline (a line cut short by the',
      'monitor: docket show <id>). One you already work on is not printed again, and stays where it is when it',
      'waits for the owner (review, blocked) or is closed.',
      'Refused when another running session holds a ticket: take another one. --force takes it over, only',
      'when the user asked you to: that session is told and stops listening on it.',
      'Then it stays open. Owner actions: comment, send back, answer, approve, drop, any status change. A',
      'ticket he hands back with words (comment, send back, answer) moves to doing for you at once.',
      'While Docket has a pull request of an approved ticket to merge, the approval is not reported alone:',
      'one line tells it with the merge ("STOIC-12 approved, PR #214 merged"), or with why the merge is blocked',
      '("STOIC-12 approved, PR #214 not merged: conflict"), to fix on the branch and push. An approval the',
      'owner wrote something with is reported at once.',
      'What the server reads on GitHub about the pull requests of a ticket is reported too, once each: a red',
      'CI ("STOIC-12: PR #214: CI failed on 4f2a9c1: test"), a review, a comment. No other watch is needed.',
      'What to do about an action follows it on "→" lines, said once for the actions of a batch it applies to.',
      'Example: docket claim STOIC-12 STOIC-14',
      '  STOIC-12 approved (review → done)',
      '      → Accepted. A PR that Docket has to merge comes next, merged or not: wait for it.',
      '  STOIC-14 sent back (review → todo): Keep the old icon',
      '      → The text is an instruction, and the ticket is yours again, in doing: do it, docket done again.',
      'It remembers what it printed to your session: when the monitor ends it, start the same command again,',
      'nothing is repeated. It ends by itself once every ticket is closed, or after 2 hours with nothing',
      'happening on them: do not start it again then, the owner resumes you from the ticket.',
      'Run by the user, it only takes the tickets and prints them.',
    ],
  },
  {
    command: 'log',
    usage: [
      'docket log <id> progress|problem|solution|decision "<title>" [--body <md> | --body-file <path|->]',
      '           [--attach <path>[::<caption>]]... [--link <url>[::<label>]]... [--force]',
    ],
    about: 'Journal a major step, with its evidence.',
    notes: [
      'Example: docket log STOIC-12 problem "Safari ignores the resize event" --attach safari.mov',
      'log, ask, done and status are refused on a ticket another running session holds:',
      'comment instead. --force only if the user asked you to take that ticket over.',
    ],
  },
  {
    command: 'ask',
    usage: [
      'docket ask <id> "<question>" [--body <md> | --body-file <path|->] [--attach ...]... [--link ...]... [--force]',
    ],
    about: 'Ask the owner a question. The ticket moves to blocked until answered.',
    notes: ['The answer comes through your docket claim, and the ticket is yours again, in doing.'],
  },
  {
    command: 'done',
    usage: [
      'docket done <id> "<one-line summary>" [--body <md> | --body-file <path|->] [--attach ...]... [--link ...]...',
      '           [--pr <url>]... [--force]',
    ],
    about: 'Hand the ticket over with a final summary. It moves to review; the owner sets done.',
    notes: ['--pr links a pull request to the ticket, like docket pr. Repeat it for several pull requests.'],
  },
  {
    command: 'pr',
    usage: ['docket pr <url> <id>... [--remove] [--force]'],
    about: 'Link a GitHub pull request to the tickets it covers, as soon as it exists.',
    notes: [
      'A ticket may have several pull requests (a follow-up after a send back), a pull request several tickets.',
      'docket show lists them with their state, CI, reviews and conflicts, as the server reads them with gh.',
      'Approving a ticket makes Docket merge its open pull requests (squashed into one commit named after the',
      'pull request, branch deleted), each one once all its tickets are approved and its CI is green. Linked',
      'after the approval, it is not merged.',
      '--remove unlinks it. Example: docket pr https://github.com/acme/stoic/pull/214 STOIC-12 STOIC-14',
    ],
  },
  {
    command: 'fixing',
    usage: ['docket fixing <id>'],
    about: 'Tell the owner you are fixing a pull request of the ticket: its red CI, or what keeps it unmerged.',
    notes: [
      'Run it as soon as you start on a "CI failed" or "not merged" line of docket claim: the web UI shows the',
      'agent fixing it, until the CI is not red anymore, Docket merges the pull request or reports another',
      'blocker.',
    ],
  },
  {
    command: 'status',
    usage: ['docket status <id> <status> [--note <text>] [--force]'],
    about: 'Set the status directly (the note is journaled with the change).',
  },
  {
    command: 'edit',
    usage: [
      'docket edit <id> [--title <t>] [--body <md> | --body-file <path|->] [-t <type>] [-p <priority>]',
      '           [--tag <t>]... [--branch <b>]',
    ],
    about: 'Edit ticket fields. --tag replaces the tag list; an empty value clears --tag or --branch.',
    notes: [
      "Tags come from the app's list only (docket show prints it). Wrong or missing on your ticket: fix them,",
      'the timeline shows the change.',
    ],
  },
  {
    command: 'comment',
    usage: ['docket comment <id> "<text>"'],
    about: 'Add a comment to the timeline. Open to every session, even on a ticket another one holds.',
  },
  {
    command: 'rm',
    usage: ['docket rm <id> --yes'],
    about: 'Delete a ticket, its timeline and its artifact files.',
  },
  {
    command: 'journal',
    usage: [
      'docket journal [--problems] [--since <30m|6h|2d|15:40|date>] [--source <source>] [--limit <n>]',
      'docket journal <entry>',
    ],
    about: "Print Docket's own journal: what the server does in the background, and the problems it meets.",
    notes: [
      'To debug Docket itself: an update blocked or failed, a pull request not merged, an agent not launched.',
      'The latest 50 entries, oldest first, each problem with the start of what the tools said. <entry> (2290)',
      'prints one in full. A problem repeated is one entry, counted (x3 since 14:20). Kept 14 days.',
      'Sources: server update prs checkouts agents cleanup notify rewrite backup. The web UI shows it at /journal.',
    ],
  },
  {
    command: 'serve',
    usage: ['docket serve [--port <n>]'],
    about: 'Run the web UI and API in the foreground (default port 7878, or $DOCKET_PORT).',
    notes: [
      'Run from a clone of Docket on main, the server follows origin/main by itself: it pulls, installs,',
      'rebuilds the UI and restarts as the new commits require. DOCKET_SELF_UPDATE=off turns that off.',
    ],
  },
  {
    command: 'open',
    usage: ['docket open [<id>|<app>]'],
    about: 'Open the web UI in the browser, starting the server in the background if needed.',
  },
  {
    command: 'service',
    usage: ['docket service install|uninstall|status [--label <label>]'],
    about: 'Run the server as a macOS LaunchAgent: up after login, restarted if it stops (opt-in).',
    notes: [
      'install writes ~/Library/LaunchAgents/<label>.plist (default dev.docket.server) and loads it.',
      'It keeps DOCKET_HOME and DOCKET_PORT when they are set, and logs to $DOCKET_HOME/server.log.',
    ],
  },
  {
    command: 'shot',
    usage: ['docket shot <url> <out.png> [--size <W>x<H>] [--full] [--dark] [--wait <ms>]'],
    about: 'Screenshot a web page with a headless browser, to attach it with --attach.',
    notes: [
      'Defaults: 1440x900, light, waits 1000 ms after load for the page to settle.',
      '--full captures the whole page height. <url> may be a local file or host:port.',
      'Browser: $DOCKET_BROWSER, else Playwright chrome-headless-shell, else Chrome, Chromium, Brave, Edge.',
      'Example: docket shot localhost:5173/settings after.png --full',
    ],
  },
  {
    command: 'help',
    usage: ['docket help [command]'],
    about: 'Print this reference, or the entry of one command.',
  },
];

const OUTRO = 'Data: $DOCKET_HOME (default ~/.docket). Web UI: http://localhost:7878/t/<id>.';

export function helpText(command?: string): string {
  if (!command) return [INTRO, '', 'Commands', ...ENTRIES.flatMap(summaryLines), '', OUTRO].join('\n');
  return summaryLines(findEntry(command)).join('\n');
}

// One line, for error messages: continuation lines are joined, alternative forms separated by " | ".
export function usageOf(command: string): string {
  const usage = findEntry(command).usage.join('\n');
  return `Usage: ${usage.replace(/\n\s+/g, ' ').replaceAll('\n', ' | ')}`;
}

function findEntry(command: string): HelpEntry {
  const entry = ENTRIES.find((candidate) => candidate.command === command);
  if (!entry) throw new DocketError('invalid', `Unknown command "${command}", run "docket help"`);
  return entry;
}

function summaryLines(entry: HelpEntry): string[] {
  return [
    ...entry.usage.map((line) => `  ${line}`),
    ...[entry.about, ...(entry.notes ?? [])].map((line) => `      ${line}`),
  ];
}
