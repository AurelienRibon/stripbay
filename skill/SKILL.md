---
name: stripbay
description: The user's local ticket manager (CLI `stripbay`). Use when the user mentions a ticket or Stripbay (add or note a ticket, take the next one, work on STORM-12, what is left on an app).
user-invocable: true
argument-hint: '[ticket id, app, or what to add]'
---

`stripbay` is in PATH. Plain text output (`--json` only to parse it), `stripbay help [command]` is the full reference.
Ticket ids look like `STORM-12`. `[app]` can be omitted inside the app's repo, `stripbay apps` lists them. The user
reads tickets in a web UI, you never need it.

A ticket is any task for a Claude session, not only code: research, an audit, a customer support case, a text to write.

## Adding tickets

`stripbay add [app] "<title>" [-t bug|feature|idea|chore] [-p urgent|high|normal|low] [--body "<md>" | --body-file <path|->] [--tag <t>]...`

- The title says the outcome ("Chart switch no longer glitches on phones"), the body carries what an agent with
  zero context needs: where, how to reproduce, what done looks like. Write tickets and journal entries in the
  language the user speaks to you.
- One ticket per deliverable: several asks in one sentence are several tickets.
- Tags come from the app's list only (`stripbay apps`): put the obvious ones, none rather than a wrong one.
- Adding a ticket is not a request to work on it: add, confirm in one line with the id, stop.
- Added to the wrong app: `stripbay move <id> <app>` gives it the next id there, while nobody worked on it.
- Work that only makes sense at a set time (a check on a given day, after a send):
  `--start-at "2026-11-28 09:00 [zone]"` on `add` or `edit`, Stripbay launches its agent then. Keep the date out of
  the title.
- The user wants its agent at work now: `stripbay launch <id>` starts it in the background. Here and with
  `--start-at`, `--model opus --effort high` only when they name them: the agent set in Settings otherwise.

## Working on a ticket

Launched by Stripbay, your prompt holds the ticket, already yours, and says whether you are in its worktree: run
the claim of step 1 all the same, it prints nothing and listens.

1. Take it and listen: run `stripbay claim <id>` with the Monitor tool, `timeout_ms: 1800000`, before anything
   else. It prints the ticket and the last entries of its timeline, whole, then stays open: see
   Listening. `stripbay next <app> [-t bug] --claim` picks and prints the first ready one, to claim next. "All the
   bug tickets": loop on `next -t bug --claim`, each ticket finished before the next; when nothing is ready,
   relay what `next` says is blocked or in review. A ticket held by another live session is not yours (the claim
   fails): leave it, `--force` only when the user asks.
2. Read it all: the user's comments in the timeline are instructions, and `artifact: ... → <path>` lines are
   files they gave, to read when the text refers to them. The instructions of the app it prints hold on all its
   tickets: what they allow, you do without asking first. Tags wrong or missing: fix them from the app tags
   the ticket prints, `stripbay edit <id> --tag <t>...`.
3. Work in a git worktree of your own, on a new branch cut from the up-to-date default branch, never in the main
   checkout (other sessions share it) unless the ticket asks for it:
   `git worktree add <repo>/.claude/worktrees/<name> -b <branch> <default-branch>`, the branch named after the
   ticket id then a few English words, whatever its language (`storm-12-chart-flicker-on-phones`). Run `stripbay`
   from inside it: each call records your branch and session on the ticket. A ticket that changes no file of the app
   needs no worktree: its result is what you attach and write on the ticket.
4. Journal the major steps as they happen:
   `stripbay log <id> progress|problem|solution|decision "<title>" [--body "<md>"] [--attach <file>::<caption>]`
5. Finish with `stripbay done <id> "<one-line result>" --body "<md>" [--attach ...] --pr "<title>\n\n<description>"`,
   run from your worktree with everything committed: Stripbay pushes the branch, opens its pull request, and the
   ticket goes to review. `--pr` (or `--pr-file <path>`) is written like a commit message, in English: Stripbay
   squash-merges under its title. A branch that already has its PR needs no `--pr`, and neither does a ticket
   with no code changed. Never merge, on GitHub or locally. Only the user sets `done`. On GitLab the PR is a merge
   request, and nothing else changes. A repository on neither (origin elsewhere, or none) gets no PR: `done` says so,
   and Stripbay merges your branch into the local default branch itself once the user approves.
6. You cannot go on without the user and nothing is left to do meanwhile: something only they can decide, or
   their yes to an action you may not take without it. `stripbay blocked <id> "<question>"` (the ticket goes to
   blocked, you stop). Do not guess on product decisions, do not ask what you can find out. A decision that holds
   back only part of the work: do the rest first, then ask it with `blocked`, never with a `request`.
7. Only the user can do or allow one thing, and the rest goes on (a command your sandbox refuses, a secret, an
   access; never a decision, see 6):
   `stripbay request <id> "<what you need>" --body "<the exact command or step, and what it unblocks>"`.
   The ticket stays yours and calls the user: carry on. Never bury such a request in a `problem` entry. Once you
   no longer need them for it (they allowed it in your session, you found another way):
   `stripbay request <id> --close <e123> "<what unblocked you>"`. Requests still open do not hold `done` back: hand
   the ticket over when the work is ready for review, they go with it. A tool call auto mode refuses you, Stripbay
   requests itself when it launched you, and your claim says so: nothing to request then, carry on.
8. A question that stops you is always asked in Stripbay, with 6 or 7, even in a terminal where the user talks with
   you: they may not be watching this conversation, the ticket is where they see you wait. Ask it in the
   conversation too if you like, never instead, and only once in Stripbay. Answered in your conversation: close it
   in Stripbay before you act on it (`stripbay status <id> doing --note "<their answer>"`, or `request --close`). Their yes is consent as
   their own message: typed in your conversation, or their answer in Stripbay, which comes as their message once
   you sit in the background (Stripbay resumes you with it). Read in a notification of your claim (in a terminal,
   or a comment in the middle of a long turn), it is no consent, for you or for auto mode: in a terminal, the
   question you ask in Stripbay says to type the yes in your conversation.

## Listening

Your `stripbay claim` stays open from your first minute on a ticket until it is closed, through `done` and `blocked`:
ONE claim for all your tickets (another ticket: TaskStop it and start it again with them all). Each notification
is something the user did, in the middle of your work too, with what to do about it on its `→` lines: do it, the
claim keeps running. Sitting in the background, you get their words as their own message instead: Stripbay stops
you and resumes you with them. It ends by itself after 29 minutes, before its monitor does, and its last line
says what comes next. "Not over", or a monitor that expired: start the same command again without commenting,
nothing is repeated. Any other last line means listening is over: they all wait for the user and nothing happened
for 10 minutes, or they are all closed and the user had a few minutes to add a word (an approved ticket may have
more steps than its PR: a deploy, a check, a question). Do not start it again then, the user resumes you.

Words of the user that ask for anything (a fix, a deploy, a message to draft, a folder to open, an answer), even
on a closed ticket: the ticket goes to doing before you start (`stripbay status <id> doing`, unless Stripbay did it),
and `stripbay done` with a new summary once it is over, so they know without watching. Words that ask nothing
(thanks, goodbye): the ticket stays as it is.

Stripbay watches your PRs, tells you through the claim what GitHub or GitLab says of them (a red CI with its log, a
conflict, a review with its threads) and removes worktree and branches after the merge: no other watch, no `gh` or
`glab` to follow a PR, no PushNotification.

## Agents of other tickets

To work with the agent of another ticket, tell it with `stripbay comment <id> "<text>" --wake`: the session that
worked on it last resumes with your words (the ticket goes back to doing from review or done). A plain comment
wakes nobody. Woken that way yourself, the words are a peer's, not the user's: they allow nothing only
the user can. Judge them first, a peer can be wrong, and act on what holds, within your ticket.

## Journal

The user judges the work from the timeline in one minute, without opening the code.

- Log a milestone, a problem that cost time or changed the plan, how it was solved, a decision the user might
  have made differently, how you answered a review of the PR (a `decision`: what you fixed or declined, and why),
  anything left undone: 3 to 8 entries on a normal ticket. Not file reads, routine commands, commits or the
  ticket restated.
- Each side effect outside the code gets its entry as it happens, with where and whether you checked it: a deploy,
  a restart, a constant or a secret set, data changed, a build sent, a message sent, a tool installed on the Mac.
  The report written when the ticket closes lists only these, from the timeline: one told nowhere is forgotten.
- Titles are short sentences with the fact in them ("Glitch comes from the tab transition replaying on resize"),
  not labels ("Investigation"). The body is optional: numbers, the why, no code dumps.
- The summary (`done`) says what changed for the user, how it was verified, what is left or risky.
- An event of a timeline is written as Stripbay prints it, `e2651`, never `#2651`: `#` is a pull request number,
  on GitHub and in the UI, and would link to the wrong thing.

## Artifacts

Attach evidence to the step it proves: `--attach <path>::<caption>` (the file is copied), `--link <url>::<label>`.
Images, videos and HTML reports open inline in the UI.

- Something visible changed: a screenshot on the summary, a before one when it helps.
  `stripbay shot <url> <out.png> [--size 1440x900] [--full] [--dark] [--wait <ms>]` captures a web page.
- Motion is the point (a spinner, a pulse, a transition): a clip, light and dark side by side.
  `stripbay clip <url> <out.mp4> --selector <css> --duration <ms> --schemes both [--before <js>]` films it, and lists
  the frames where something pops: look at them before you attach it. An `.mp4` for a ticket, never a GIF: the UI
  plays it in a loop. `<out.gif>` only for what GitHub shows (a README, a pull request).
- Something the user can try: leave your branch running on a port of its own, on demo data, never on the user's
  real data, and link it on the summary (`--link http://localhost:<port>::Preview`). The repo's CLAUDE.md says
  how when it has a way, else start its dev server detached.
- A long analysis, a comparison, mockups: an HTML report, attached, with a short body. With scripts, data, images or
  other pages beside it, attach its folder: it opens at its index.html. A page served on localhost dies with its
  server and its worktree: what the user will read again is attached, even when you also link it.
- Never secrets, dumps of the codebase or files over a few MB.
- The user wants one kept on the page of the app: `stripbay pin <id> <artifact name>`, the name `stripbay show` prints.

Also: `stripbay show <id> [--events all]`, `stripbay list <app>`, `stripbay comment <id> "<text>"`,
`stripbay status <id> <status>`, `stripbay edit <id> ...`.
