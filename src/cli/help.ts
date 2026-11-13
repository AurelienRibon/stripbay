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
  docket next --claim               claim the most urgent todo ticket of this app and print it
  docket claim STOIC-12             or claim a given ticket
  docket log STOIC-12 progress "Reproduced on iPhone 13" --attach shot.png::"before the fix"
  docket log STOIC-12 decision "Keep the v1 endpoint" --body "Two clients still call it."
  docket ask STOIC-12 "Drop Safari 15 support?"
                                    ticket becomes blocked until the owner answers
  docket done STOIC-12 "Fixed the chart switch glitch" --body-file summary.md --pr <pr-url>
                                    final summary; ticket goes to review, the owner closes it
  docket wait --follow STOIC-12 STOIC-14
                                    under a monitor: prints what the owner does on them (approves, sends
                                    back, answers, comments) as he does it, until both are closed
Pull requests: never merge one yourself. When the owner approves a ticket, Docket merges its PRs (or the
owner does, in an app set to manual merge). A PR it cannot merge (conflict, red CI, draft, changes requested)
comes back through docket wait: fix it on its branch and push, Docket retries. So do a red CI and the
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
  A ticket in doing belongs to the session that claimed it: other sessions only comment on it.
  Types: bug feature idea chore. Priorities: urgent high normal low.
  Statuses: backlog todo doing blocked review done dropped.`;

const ENTRIES: HelpEntry[] = [
  {
    command: 'apps',
    usage: ['docket apps'],
    about: 'List apps with their open ticket counts and paths.',
  },
  {
    command: 'app',
    usage: [
      'docket app add <key> --name <name> --prefix <P> [--color #hex] [--path <dir>]... [--desc <text>] [--private]',
      '           [--manual-merge]',
      'docket app edit <key> [--name <name>] [--color #hex] [--path <dir>]... [--desc <text>] [--private|--public]',
      '           [--manual-merge|--auto-merge]',
    ],
    about: 'Register or edit an app. --path dirs are used to infer the app from the cwd.',
    notes: [
      'edit --path replaces the whole path list.',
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
    about: 'Print the first todo ticket (priority, then oldest). --claim also claims it, atomically.',
    notes: ['When none is left, lists the matching tickets that are blocked, in review or doing.'],
  },
  {
    command: 'claim',
    usage: ['docket claim <id> [--force]'],
    about: 'Move a ticket to doing for your session and print it.',
    notes: [
      'Refused when another running session holds the ticket: take another one.',
      '--force takes it over: only when the user asked you to. Claiming a ticket you hold is a no-op.',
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
      'log, ask, done and status are refused on a ticket another running session holds in doing:',
      'comment instead. --force only if the user asked you to take that ticket over.',
    ],
  },
  {
    command: 'ask',
    usage: [
      'docket ask <id> "<question>" [--body <md> | --body-file <path|->] [--attach ...]... [--link ...]... [--force]',
    ],
    about: 'Ask the owner a question. The ticket moves to blocked until answered.',
    notes: ['The answer is a user comment in `docket show <id>`; `docket claim <id>` then resumes the ticket.'],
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
    command: 'wait',
    usage: ['docket wait <id>... [--follow] [--since <eventId>] [--timeout <minutes>]'],
    about: 'Block until the owner acts on one of the tickets, print what he did and exit. Run it in the background.',
    notes: [
      'Owner actions: approve, send back, answer, comment, drop, any status change. Agent entries never wake it.',
      'Without --since, what the owner did after the last agent entry of each ticket counts: an approval made',
      'before the command started is reported at once. Closed tickets with nothing new are not waited on.',
      'While Docket has a pull request of an approved ticket to merge, the approval is not reported alone:',
      'one line tells it with the merge ("STOIC-12 approved, PR #214 merged"), or with why the merge is blocked',
      '("STOIC-12 approved, PR #214 not merged: conflict"), to fix on the branch and push. An approval the',
      'owner wrote something with is reported at once.',
      'What the server reads on GitHub about the pull requests of a ticket is reported too, once each: a red',
      'CI ("STOIC-12: PR #214: CI failed on 4f2a9c1: test"), a review, a comment. No other watch is needed.',
      'What to do about an action follows it on "→" lines, said once for the actions of a batch it applies to.',
      'The output ends with the open tickets and the command to relaunch, with --since so nothing replays.',
      'After --timeout (default 110 minutes) it prints "No owner action yet." and that command.',
      'Example: docket wait STOIC-12 STOIC-14',
      '  STOIC-12 approved (review → done)',
      '      → Accepted. A PR that Docket has to merge comes next, merged or not: wait for it.',
      '  STOIC-14 sent back (review → todo): Keep the old icon',
      '      → The text is an instruction: docket claim <id>, do it, docket done again.',
      '  Still open: STOIC-14',
      '  Relaunch: docket wait STOIC-14 --since 412',
      '--follow keeps going instead: it prints each action as it comes and exits once every ticket is closed.',
      'Run it under a monitor (Claude Code: the Monitor tool), each print is a notification. It remembers what',
      'it printed to your session: started again with the same command, it repeats nothing. No timeout unless',
      '--timeout is given.',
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
    about: 'Edit ticket fields. --tag replaces the tag list; an empty value clears --branch.',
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
