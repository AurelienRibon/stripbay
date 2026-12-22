import { StripbayError } from '../core/errors';
import { AGENT_EFFORTS, AGENT_MODELS } from '../core/types';
import { uiUrl } from './format';

// The canonical documentation agents read: `stripbay help` prints everything, `stripbay help <command>` one entry.

interface HelpEntry {
  command: string;
  usage: string[];
  about: string;
  notes?: string[];
}

const INTRO = `stripbay: local ticket tracker shared by the owner (web UI) and Claude Code agents (this CLI).

Agent workflow
  stripbay claim STORM-12             under a monitor: take the ticket, print it, then stay open and print what
                                      the owner does on it (comments, sends back, answers, approves) as he does
                                      it, from your first minute of work until it is closed
  stripbay next --claim               or reserve the most urgent todo ticket of this app, then stripbay claim it
  stripbay log STORM-12 progress "Reproduced on iPhone 13" --attach shot.png::"before the fix"
  stripbay log STORM-12 decision "Keep the v1 endpoint" --body "Two clients still call it."
  stripbay blocked STORM-12 "Drop Safari 15 support?"
                                      a decision only the owner makes, or his yes to an action, once the work
                                      that does not need it is done: the ticket is blocked until he answers.
                                      Even in a terminal: he may not be watching it
  stripbay request STORM-12 "Delete the old bucket by hand" --body "My sandbox refuses: s5cmd rm 's3://tmp/old/*'"
                                      only the owner can do or allow one thing (never a decision), and the rest
                                      goes on: he is called, the ticket stays yours
  stripbay done STORM-12 "Fixed the chart switch glitch" --body-file summary.md --pr "Debounce the chart switch"
                                      from your worktree: pushes the branch, opens its pull request, final
                                      summary; ticket goes to review, the owner closes it
  stripbay resolve t41 t42 "Moved the export out, in 4f2a9c1."
                                      answers review threads of the pull request and resolves them
Pull requests are Stripbay's, and so are the merge requests of GitLab (its !12 is PR #12 here): stripbay done opens
yours, stripbay claim tells you what is said of it (a red CI with the end of its log, a conflict, a review with its
threads, whole), with what to do about it. When the owner approves a ticket, Stripbay merges its PRs (or the owner
does, in an app set to manual merge), then removes their worktree and branches. Never merge one yourself. A PR it
cannot merge (conflict, red CI, draft, changes requested) comes back through stripbay claim: fix it on its branch and
push, Stripbay retries. Without GitHub or GitLab (origin elsewhere, or none), there is no PR: Stripbay merges the
branch into the local default branch the same way, and a conflict comes back the same way: merge the default branch
into yours and commit.
Journal the major steps (progress, problem, solution, decision), not every command you run.
Attach evidence: screenshots, videos, HTML reports (--attach copies the file, or a folder that opens at its
index.html), links (--link).

Conventions
  [app]: app key or prefix; when omitted, inferred from the current directory.
  <id>: ticket id, case-insensitive (storm-12). Read commands accept --json.
  You act as an agent when CLAUDE_CODE_SESSION_ID is set (Claude Code sets it), else as the user.
  --body <md|-> | --body-file <path|-> markdown body, "-" reads stdin.
  --attach <path>[::<caption>]         copy a file, or a folder with its index.html, into the ticket (repeatable).
  --link <url>[::<label>]              attach a link (repeatable).
  A value starting with "-" goes last, after the options and --:
                                       stripbay add luck -t chore -- "-50% load time"
  A ticket belongs to the session that claimed it, while it is in doing or that session listens on it:
  other sessions only comment on it.
  Types: bug feature idea chore. Priorities: urgent high normal low.
  Statuses: backlog todo doing blocked review done dropped.`;

const START_AT_NOTES = [
  'At --start-at, Stripbay launches an agent on the ticket by itself, as stripbay launch would: --model and --effort',
  'choose it, the agent set in Settings for what they leave out. The time is in the zone of this machine unless one',
  'follows it (America/New_York, +01:00, UTC). Until then the ticket stays todo, and stripbay next leaves it.',
];

const ENTRIES: HelpEntry[] = [
  {
    command: 'apps',
    usage: ['stripbay apps'],
    about: 'List apps with their open ticket counts, tags and paths.',
  },
  {
    command: 'app',
    usage: [
      'stripbay app add <key> --name <name> --prefix <P> [--color #hex] [--path <dir>]... [--private]',
      '             [--manual-merge] [--tag <t>]...',
      'stripbay app edit <key> [--key <key>] [--prefix <P>] [--name <name>] [--color #hex] [--path <dir>]...',
      '             [--private|--public] [--manual-merge|--auto-merge] [--tag <t>]...',
      '             [--rename-tag <tag>:<new name>]...',
    ],
    about: 'Register or edit an app. --path dirs are used to infer the app from the cwd.',
    notes: [
      'edit --path replaces the whole path list.',
      '--tag sets the only tags the tickets of the app may carry, each with a color of its own. edit --tag replaces',
      'the list (an empty value clears it): a tag left out comes off the tickets that carried it. --rename-tag',
      'renames one on its tickets too, it keeps its color.',
      'edit --prefix renames the tickets (STORM-12 becomes ST-12), their former ids still find them. It waits until',
      'no agent listens on a ticket of the app.',
      '--private: the web UI leaves the app out while the owner hides private apps. The CLI shows it as usual.',
      '--manual-merge: the owner merges the pull requests himself, and approves a ticket once they',
      'are merged. Default (--auto-merge): approving a ticket makes Stripbay merge its pull requests.',
      'Example: stripbay app add storm --name STORM --prefix STORM --path ~/Dev/storm',
    ],
  },
  {
    command: 'add',
    usage: [
      'stripbay add [app] "<title>" [-t bug|feature|idea|chore] [-p urgent|high|normal|low] [-s backlog|todo]',
      '             [--body <md> | --body-file <path|->] [--tag <t>]...',
      '             [--start-at "<YYYY-MM-DD HH:MM> [zone]" [--model <m>] [--effort <e>]]',
    ],
    about: 'Create a ticket. Defaults: feature, normal, todo (ideas go to backlog).',
    notes: [
      '--tag takes the tags of the app only (stripbay apps lists them).',
      ...START_AT_NOTES,
      'Example: stripbay add "Chart flickers on resize" -t bug -p high --tag ui',
      'A title starting with "-": options first, then --: stripbay add luck -t chore -- "-50% load time"',
    ],
  },
  {
    command: 'list',
    usage: ['stripbay list [app] [-t <type>] [-s <status>[,<status>]] [--tag <t>] [--search <q>] [--all]'],
    about: 'List open tickets (not done/dropped) by priority, the most recent first. --all includes closed ones.',
    notes: ['Without [app] and outside any app path, lists every app.'],
  },
  {
    command: 'show',
    usage: ['stripbay show <id> [--events <N>|all]'],
    about: 'Print a ticket with the last 10 entries of its timeline and artifact paths.',
    notes: [
      'The timeline holds what people wrote, not the events Stripbay records (status and tag changes, the text a',
      'ticket was rewritten from, pull requests, sessions). --events all prints every event.',
      'The instructions of its app for agents come with it, with what they may do without asking.',
    ],
  },
  {
    command: 'next',
    usage: ['stripbay next [app] [-t <type>] [--claim]'],
    about: 'Print the first todo ticket (priority, then oldest). --claim also moves it to doing for you, atomically.',
    notes: [
      'It does not listen: run stripbay claim on the ticket next.',
      'When none is left, lists the matching tickets that are blocked, in review or doing.',
    ],
  },
  {
    command: 'claim',
    usage: ['stripbay claim <id>... [--force] [--timeout <minutes>]'],
    about: 'Take the tickets for your session, then listen on them: what the owner does is printed as it comes.',
    notes: [
      'Run it under a monitor (Claude Code: the Monitor tool), each print is a notification. One claim for all',
      'your tickets: to add one, stop it and start it again with them all.',
      'A ticket new to your session moves to doing and is printed as stripbay show prints it. A long text comes',
      'in several notifications, each saying that another follows: nothing is cut, long lines are only folded.',
      'One you already work on is not printed again, and stays where it is when it',
      'waits for the owner (review, blocked) or is closed. When you start listening on it again, its open pull',
      'requests are printed if one needs you (a red CI, a conflict, a thread to resolve), threads whole.',
      'At each start, the requests still open on the tickets you work on are printed, with the command that',
      'closes them: the owner may have allowed one in your session meanwhile.',
      'Refused when another running session holds a ticket: take another one. --force takes it over, only',
      'when the user asked you to: that session is told and stops listening on it.',
      'Then it stays open. Owner actions: comment, send back, answer, approve, drop, any status change, a request',
      'of yours he handled. His words reach a session sitting in the background as his own message instead: the',
      'server stops it, this claim with it, and resumes it with them. His answer to a request of yours waits for',
      'the end of your turn for that. A',
      'ticket he hands back with words (comment, Continue, answer) moves to doing for you at once. So does one',
      'he approves with words (Merge & continue): Stripbay merges its PRs, his words are your next step.',
      'A tool call auto mode refused you, when Stripbay launched your session: the request Stripbay made of it for',
      'you is reported, then the verdict of the owner. Allowed, the very same call goes through.',
      'While Stripbay has a pull request of an approved ticket to merge, the approval is not reported alone:',
      'one line tells it with the merge ("STORM-12 approved, PR #214 merged"), or with why the merge is blocked',
      '("STORM-12 approved, PR #214 not merged: conflict"), to fix on the branch and push. An approval the',
      'owner wrote something with is reported at once.',
      'What the server reads on GitHub or GitLab about the pull requests of a ticket is reported too, once each and whole:',
      'a red CI ("STORM-12: PR #214: CI failed on 4f2a9c1: test") with the end of the log of the failed jobs as',
      'files, a conflict, a comment, a review with the threads it wrote in, each under the name stripbay resolve',
      'takes ("[t41] src/chart.ts:12"). The owner sees you repairing a red CI or a blocked merge from the moment',
      'you are told. No other watch is needed.',
      'What to do about an action follows it on "→" lines, said once for the actions of a batch it applies to.',
      'Example: stripbay claim STORM-12 STORM-14',
      '  STORM-12 approved',
      '      → Accepted. A PR that Stripbay has to merge comes next, merged or not: wait for it.',
      '  STORM-14 sent back: Keep the old icon',
      '      → The text is an instruction, and the ticket is yours again, in doing: do it, stripbay done again.',
      'It ends by itself after 29 minutes, before its monitor does (30 minutes at most), and its last line says',
      'what comes next. "Not over": start the same command again, it remembers what it printed to your session',
      'and repeats nothing but the open requests. The same after a monitor ended it. Any other last line: the',
      'tickets all wait for the owner and nothing happened on them for 10 minutes (30 while its time is not up),',
      'or they are all closed and he had a few minutes to add a word to those he approved. Do not start it again',
      'then, the owner resumes you from the ticket. --timeout sets another time, and then says nothing at its end.',
      'Run by the user, it only takes the tickets and prints them.',
    ],
  },
  {
    command: 'log',
    usage: [
      'stripbay log <id> progress|problem|solution|decision "<title>" [--body <md> | --body-file <path|->]',
      '             [--attach <path>[::<caption>]]... [--link <url>[::<label>]]...',
    ],
    about: 'Journal a major step, with its evidence.',
    notes: [
      'Example: stripbay log STORM-12 problem "Safari ignores the resize event" --attach safari.mov',
      'log, blocked, request, done, status and pr are refused on a ticket another running session holds:',
      'comment instead. stripbay claim --force takes it over, only if the user asked you to.',
    ],
  },
  {
    command: 'blocked',
    usage: [
      'stripbay blocked <id> "<question>" [--body <md> | --body-file <path|->] [--attach ...]... [--link ...]...',
    ],
    about: 'You cannot go on without the owner: ask him. The ticket moves to blocked until answered.',
    notes: [
      'The answer comes as his own message (Stripbay resumes you with it), through your stripbay claim in a terminal,',
      'and the ticket is yours again, in doing.',
      'A decision only he makes (product, scope, a choice between options) is asked here, never with stripbay',
      'request: he answers it in one place. Work left that does not depend on the answer: do it first, then ask.',
      'An authorization that holds back all the work left counts too: his yes to an action you may not take',
      'without it.',
      'Asked here even in a terminal where he talks with you: he may not be watching it, the ticket is where he',
      'sees you wait. Answered in your session: stripbay status <id> doing --note "<his answer>", before you act on',
      'it. In a terminal, a yes read in your stripbay claim is no consent: the question asks him to type it in your',
      'session.',
      'A request of yours still open that the question asks again: close it.',
    ],
  },
  {
    command: 'request',
    usage: [
      'stripbay request <id> "<what you need>" [--body <md> | --body-file <path|->] [--attach ...]... [--link ...]...',
      'stripbay request <id> --close <request> ["<what unblocked you>"]',
    ],
    about: 'Call the owner for one thing only he can do or allow, while you go on with the rest.',
    notes: [
      'A command your sandbox refuses, a secret, an access: the body gives the exact command or step, and what it',
      'unblocks. The ticket keeps its status and stays yours, and shows a raised hand until the request is handled.',
      'Made here even in a terminal where he talks with you: he may not be watching it.',
      'Never a decision or a question, even one that holds back only part of the work: that is stripbay blocked.',
      'Nor what holds back all the work left: you have nothing to go on with, that is stripbay blocked too.',
      'The owner handles it from the UI: his words come as his own message once your turn is over (Stripbay resumes',
      'you with them), his go-ahead. In a terminal your stripbay claim tells you, which is none: ask for it in your',
      'session. Or he lets you do it from your session: then close it yourself with --close and its id, as stripbay',
      'request printed it, before you act on it. Until then, it is printed again when your stripbay claim starts and',
      'after your log, blocked, request and done. stripbay done hands the ticket over with it still open, for the',
      'owner to handle.',
      'Example: stripbay request STORM-12 --close e2041 "Allowed in the session, the bucket is deleted"',
      'Not for a tool call auto mode refused a session Stripbay launched: Stripbay requests it itself, and stripbay',
      'claim says so.',
    ],
  },
  {
    command: 'done',
    usage: [
      'stripbay done <id> "<one-line summary>" [--body <md> | --body-file <path|->] [--attach ...]... [--link ...]...',
      '           [--pr "<title>\\n\\n<description>" | --pr-file <path|->]',
    ],
    about: 'Deliver the work and hand the ticket over with a final summary. It moves to review; the owner sets done.',
    notes: [
      'Run it from your worktree. It pushes the branch you are on and opens its pull request, never as a draft,',
      'then links it to the ticket. --pr is the pull request, written like a commit message, in English: the',
      'title on the first line (Stripbay squash-merges under it), then its description.',
      'A branch that already has its pull request is only pushed: --pr is not needed, and given again it',
      'replaces the title and the description. One pull request for several tickets: stripbay done each of them',
      'from the same branch.',
      'Refused while changes are uncommitted: commit them, or remove what is not part of the work.',
      'Hand it over whenever the work is ready for the owner to look at: the requests still open go to review with',
      'it, printed after the summary. Close first those he allowed in your session or you no longer need.',
      'No pull request, and none needed, from a folder with no branch of work: outside a repository, on the',
      'default branch, or on a branch with no commit of its own. The second line of the output says which.',
      'With origin on GitLab, it opens a merge request the same way: gitlab.com, or any GitLab glab is logged in to.',
      'A repository whose origin is elsewhere, or that has none, gets no pull request: nothing is pushed, and',
      'Stripbay squashes the branch into the local default branch itself once the owner approves the ticket, then',
      'tidies up after it. --pr is optional there: its title names that commit, else the ticket title does.',
      'With origin on GitHub, refused while gh is not installed or not logged in: nothing is pushed. On GitLab,',
      'refused while the login of glab is expired; without one, the work is merged on this machine.',
    ],
  },
  {
    command: 'pr',
    usage: ['stripbay pr <url> <id>... [--remove]'],
    about: 'Link a pull request (a merge request on GitLab) that stripbay done did not open to the tickets it covers.',
    notes: [
      'A ticket may have several pull requests (a follow-up after a send back), a pull request several tickets.',
      'stripbay show lists them with their state, CI, reviews, conflicts and the review threads still to resolve,',
      'as the server reads them with gh, or glab.',
      'Approving a ticket makes Stripbay merge its open pull requests (squashed into one commit named after the',
      'pull request, branch deleted), each one once all its tickets are approved and its CI is green. Linked',
      'after the approval, it is not merged.',
      '--remove unlinks it. Example: stripbay pr https://github.com/acme/storm/pull/214 STORM-12 STORM-14',
    ],
  },
  {
    command: 'resolve',
    usage: ['stripbay resolve <thread>... ["<reply>"]'],
    about: 'Answer review threads of a pull request and resolve them there, once what they ask is dealt with.',
    notes: [
      '<thread> is the name stripbay claim and stripbay show print before each thread to resolve: t41.',
      'The reply (English, two sentences at most: what you did, or why not) goes to every thread a person',
      'opened, signed "Claude here 👋". A thread opened by an app (Copilot) is resolved without a reply.',
      'Example: stripbay resolve t41 t42 "Moved the export out, in 4f2a9c1."',
    ],
  },
  {
    command: 'status',
    usage: ['stripbay status <id> <status> [--note <text>]'],
    about: 'Set the status directly (the note is journaled with the change).',
  },
  {
    command: 'edit',
    usage: [
      'stripbay edit <id> [--title <t>] [--body <md> | --body-file <path|->] [-t <type>] [-p <priority>]',
      '           [--tag <t>]... [--branch <b>] [--waiting "<reason>"|none]',
      '           [--start-at "<YYYY-MM-DD HH:MM> [zone]"|none [--model <m>] [--effort <e>]]',
    ],
    about: 'Edit ticket fields. --tag replaces the tag list; an empty value clears --tag or --branch.',
    notes: [
      ...START_AT_NOTES,
      'A new time keeps the agent of the schedule, but for what --model and --effort change. --start-at none removes it.',
      "--waiting, for the owner only: a ticket in review or blocked waits on someone else (a colleague's review,",
      'an answer from outside), the reason in one short line. It keeps its status and stops calling for him until',
      '--waiting none, or until its status changes.',
      "Tags come from the app's list only (stripbay show prints it). Wrong or missing on your ticket: fix them,",
      'the timeline shows the change.',
    ],
  },
  {
    command: 'comment',
    usage: ['stripbay comment <id> "<text>" [--wake]'],
    about:
      'Add a comment to the timeline. Open to every session, even on a ticket another one holds: it does not make ' +
      "yours one of the ticket's agents.",
    notes: [
      "--wake, from a session: also wakes the ticket's agent with it, as Comment & wake agent does in the UI. The",
      'session that worked on it last resumes with the comment, told it comes from you and not from the owner, and',
      'a ticket in review or done goes back to doing. A plain comment wakes nobody. Refused, with nothing written,',
      'when no agent may be woken: none worked on it, it is yours, it listens already (its claim passes on the',
      "owner's words only), it runs in a terminal or in the middle of a turn, or the server is down.",
    ],
  },
  {
    command: 'launch',
    usage: [`stripbay launch <id> [--model ${AGENT_MODELS.join('|')}] [--effort ${AGENT_EFFORTS.join('|')}]`],
    about: 'Start an agent on the ticket now, in the background, as the owner does from its page.',
    notes: [
      'The agent set in Settings for what --model and --effort leave out: the owner changes it in the UI. On a ticket',
      'still to do, or whose agent is gone. The Stripbay server starts it: refused when it does not answer. From a',
      'session, the timeline of the ticket says you launched it.',
    ],
  },
  {
    command: 'pin',
    usage: ['stripbay pin <id> <artifact>...'],
    about:
      'Keep artifacts of a ticket on the page of its app, when the owner asks for it: each one by its name, as stripbay ' +
      'show prints it (the latest of that name).',
    notes: [
      'Each is copied to <home>/pins/<app>/ and outlives its ticket. Pinning one twice keeps its pin. Only the owner',
      'unpins, from the UI: it deletes the copy.',
    ],
  },
  {
    command: 'move',
    usage: ['stripbay move <id> <app>'],
    about: 'Move a ticket created in the wrong app to the right one, as its next ticket there.',
    notes: [
      'Only a ticket nobody worked on yet moves: no agent session, no pull request. Its id changes',
      '(BAY-111 becomes STORM-46) and the former one finds nothing anymore. Tags the app lacks are dropped.',
    ],
  },
  {
    command: 'rm',
    usage: ['stripbay rm <id> --yes'],
    about: 'Delete a ticket, its timeline and its artifact files.',
  },
  {
    command: 'journal',
    usage: [
      'stripbay journal [--problems] [--since <30m|6h|2d|15:40|date>] [--source <source>] [--limit <n>]',
      'stripbay journal <entry>',
    ],
    about: "Print Stripbay's own journal: what the server does in the background, and the problems it meets.",
    notes: [
      'To debug Stripbay itself: an update blocked or failed, a pull request not merged, an agent not launched.',
      'The latest 50 entries, oldest first, each problem with the start of what the tools said. <entry> (2290)',
      'prints one in full. A problem repeated is one entry, counted (x3 since 14:20). Kept 14 days.',
      'Sources: server update prs checkouts agents cleanup notify rewrite backup. The web UI shows it at /journal.',
    ],
  },
  {
    command: 'serve',
    usage: ['stripbay serve [--port <n>] [--plan|--preflight]'],
    about: 'Run the web UI and API in the foreground, on port 7878, or $STRIPBAY_PORT.',
    notes: [
      'Run from a clone of Stripbay on main, the server follows origin/main by itself: it pulls, installs,',
      'rebuilds the UI and restarts as the new commits require. STRIPBAY_SELF_UPDATE=off turns that off.',
      'Stripbay.app as people download it updates itself with Sparkle. Built from that clone instead',
      '(bun scripts/run-from.ts app), it follows the clone: each commit rebuilds the app.',
      'With no port asked, a 7878 that another program listens on is left to it: the server takes the first',
      'free port from 7880 for this run, and writes it in <home>/port, where the CLI and Stripbay.app find it.',
      '--plan prints how Stripbay.app starts this server, as JSON, and serves nothing. --preflight loads the',
      'server and upgrades the database, then exits: the dry run of an update.',
    ],
  },
  {
    command: 'open',
    usage: ['stripbay open [<id>|<app>]'],
    about:
      'Open the UI in the window of Stripbay.app (in the browser until the server built it), starting the server in the background if needed.',
  },
  {
    command: 'service',
    usage: ['stripbay service install|uninstall|status'],
    about: 'Open Stripbay.app at login, in the menu bar, where it keeps the server running (macOS, opt-in).',
    notes: [
      'install has Stripbay.app add itself to Login Items, under its name, as the switch in Settings does, and opens',
      'it in the menu bar now. The app starts the server when none answers, and again if it is gone; quitting it',
      'from the menu bar stops the server.',
    ],
  },
  {
    command: 'doctor',
    usage: ['stripbay doctor [--json]'],
    about: 'Check what Stripbay needs on this machine: git, Claude Code and its login, the skill, stripbay in PATH.',
    notes: [
      'gh is optional: a warning only when an app is on GitHub, or a pull request is still open. So is glab, for GitLab.',
      'Each problem comes with the command that fixes it. Exit code 1 while a blocking one is left.',
      'The server runs the same checks every 10 minutes: its Settings page shows them.',
    ],
  },
  {
    command: 'setup',
    usage: ['stripbay setup'],
    about:
      'Install the skill agents read to work with Stripbay, in ~/.claude/skills/stripbay, as this Stripbay has it.',
    notes: [
      'A skill folder that is a link (to a clone of Stripbay) is left as it is.',
      'Run from Stripbay.app, it also links ~/.local/bin/stripbay to the binary of the app, unless another',
      'stripbay is there. The server of Stripbay.app does both each time it starts.',
    ],
  },
  {
    command: 'shot',
    usage: ['stripbay shot <url> <out.png> [--size <W>x<H>] [--full] [--dark] [--wait <ms>]'],
    about: 'Screenshot a web page with a headless browser, to attach it with --attach.',
    notes: [
      'Defaults: 1440x900, light, waits 1000 ms after load for the page to settle.',
      '--full captures the whole page height. <url> may be a local file or host:port.',
      'Browser: $STRIPBAY_BROWSER, else Playwright chrome-headless-shell, else Chrome, Chromium, Brave, Edge.',
      'Example: stripbay shot localhost:5173/settings after.png --full',
    ],
  },
  {
    command: 'clip',
    usage: [
      'stripbay clip <url> <out.mp4|out.gif> [--size <W>x<H>] [--selector <css> | --clip <x>,<y>,<w>,<h>]',
      '              [--duration <ms>] [--fps <n>] [--scale <n>] [--dark | --schemes light|dark|both] [--before <js>]',
      '              [--wait <ms>]',
    ],
    about: 'Film the animations of a web page into a looping clip, to attach it with --attach.',
    notes: [
      'An .mp4 for a ticket: light, and the UI plays it in a loop as it would a GIF, without slowing the page down.',
      'It is encoded by ffmpeg (brew install ffmpeg). A .gif where only an image shows, as in a README on GitHub.',
      'The animations are frozen and played frame by frame, so the clip is smooth whatever the capture speed:',
      'CSS animations and transitions, Web Animations. Motion run by timers or requestAnimationFrame keeps real time.',
      'Defaults: 1440x900, the whole viewport, 2000 ms, scale 2, light, waits 1000 ms after load. 60 fps in an .mp4,',
      'a frame per refresh of a screen, and 30 in a .gif (50 at most): pick a --fps that divides 60, it plays evenly.',
      '--selector frames the element with a margin, --clip a rectangle of the viewport. --schemes both puts light',
      'and dark side by side. --before runs JavaScript in the page to reach the state to film (open a panel, click),',
      'await allowed. A duration that is a multiple of the period of the animation loops without a jump.',
      'Then lists the pops, measured at 60 fps whatever --fps: what changes at once, in 1 to 3 frames between calm',
      'ones, with the frames of the clip to look at (from 0). A change made by --before is in frame 0, where no pop',
      'shows: delay it, document.body.animate([], 300).finished.then(() => ...) runs at 300 ms of the clip.',
      'Example: stripbay clip localhost:5173 spinner.mp4 --selector .spinner --duration 1200 --schemes both',
    ],
  },
  {
    command: 'help',
    usage: ['stripbay help [command]', 'stripbay --version'],
    about: 'Print this reference, or the entry of one command. --version: the version, and the commit of a binary.',
  },
];

const outro = () => `Data: $STRIPBAY_HOME (default ~/.stripbay). Web UI: ${uiUrl('/t/<id>')}.`;

// Commands that changed name, still called by sessions that read the skill before.
const FORMER_NAMES: Record<string, string> = { ask: 'blocked' };

export function helpText(command?: string): string {
  if (!command) return [INTRO, '', 'Commands', ...ENTRIES.flatMap(summaryLines), '', outro()].join('\n');
  return summaryLines(findEntry(command)).join('\n');
}

// One line, for error messages: continuation lines are joined, alternative forms separated by " | ".
export function usageOf(command: string): string {
  const usage = findEntry(command).usage.join('\n');
  return `Usage: ${usage.replace(/\n\s+/g, ' ').replaceAll('\n', ' | ')}`;
}

function findEntry(command: string): HelpEntry {
  const name = FORMER_NAMES[command] ?? command;
  const entry = ENTRIES.find((candidate) => candidate.command === name);
  if (!entry) throw new StripbayError('invalid', `Unknown command "${command}", run "stripbay help"`);
  return entry;
}

function summaryLines(entry: HelpEntry): string[] {
  return [
    ...entry.usage.map((line) => `  ${line}`),
    ...[entry.about, ...(entry.notes ?? [])].map((line) => `        ${line}`),
  ];
}
