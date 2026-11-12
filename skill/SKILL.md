---
name: docket
description: The user's local ticket manager (CLI `docket`). Use whenever the user mentions a ticket or Docket: "add a ticket for...", "note this idea/bug for <app>", "take the next ticket for <app>", "do all the bug tickets of <app>", "work on STOIC-12", "what is left on <app>". Covers adding tickets, picking and claiming one, journaling the work with artifacts (screenshots, reports), asking the user a question and handing the ticket over for review.
user-invocable: true
argument-hint: "[ticket id, app, or what to add]"
---

`docket` is in PATH. Output is plain text, cheap to read; add `--json` only to parse it. `docket help` is the full
reference. The user reads tickets in a web UI (`docket open [id]`), you never need the UI.

Ticket ids look like `STOIC-12`. `[app]` can be omitted when the cwd is inside the app's repo. `docket apps` lists them.

## Adding tickets

`docket add [app] "<title>" [-t bug|feature|idea|chore] [-p urgent|high|normal|low] [--body "<markdown>"]`

Long body: `--body-file <path>` or `--body-file -` (stdin, heredoc). A title starting with a dash goes last, after
`--`, with the options before it: `docket add loto -t chore -- "-50% load time"`.

- The title says the outcome ("Chart switch no longer glitches on phones"), the body carries what a fresh agent
  with zero context needs: where, how to reproduce, what done looks like. Write tickets and journal entries in
  the language the user speaks to you.
- One ticket per deliverable. Several asks in one sentence means several tickets.
- Adding a ticket is not a request to work on it. Add, confirm in one line with the id, stop.

## Working on tickets

1. Pick: `docket next <app> [-t bug] --claim` (first ready ticket by priority) or `docket claim <id>`. Both print
   the ticket and its timeline. `docket list <app> [-t bug]` to see the queue. "All the bug tickets" means: loop
   on `next -t bug --claim` until it reports nothing left, finishing each ticket before the next. When nothing
   is ready, relay what `next` says is blocked or in review instead of "nothing to do".
2. Read the whole ticket, including the user's comments in the timeline: they are instructions. Screenshots
   the user pasted show as `artifact: <name> (image) → <path>` lines: read the ones the text refers to.
3. Work in a git worktree of your own, one per ticket, on a new branch cut from the up-to-date default branch
   (EnterWorktree, or `git worktree add <repo>/.claude/worktrees/<name> -b <branch> <default-branch>`). Never
   switch branches or commit in the main checkout: other sessions share it. Only exception: the ticket asks for
   the main checkout. Run `docket` from inside the worktree: the branch and your session id are recorded at each
   call, so the user can resume your session from the ticket.
4. Journal the major steps as they happen, not at the end:
   `docket log <id> progress|problem|solution|decision "<title>" [--body "<md>"] [--attach <file>::<caption>]`
5. Finish with a pull request, in every repo: push your branch and open the PR as the `pr` skill says, but do
   not start its `pr.sh wait` (Docket watches the CI and the reviews of a ticket's PRs), then
   `docket done <id> "<one-line result>" --pr <url> --body "<md>" --attach ...` moves the ticket to review. Only the user sets `done`. Then watch it (next section). Nothing is ever merged locally
   into the default branch. A ticket that changed no code (an analysis, a report) needs no PR.
   Several PRs for one ticket: repeat `--pr`. One PR for several tickets, or a PR that exists before the work
   is finished: `docket pr <url> <id>...`. `docket show <id>` lists them with their state, CI and conflicts.
6. Stuck on something only the user can decide: `docket ask <id> "<question>"` (ticket goes to blocked), then
   move to another ticket or stop. Do not guess on product decisions, do not block on what you can find out.
   Watch it too (next section): the answer comes back through `docket wait`.

A ticket held by another live session is not yours: a refused claim or write means leave it and take another
one. `--force` only when the user asks you to take that ticket over.

## After `done` or `ask`: watch your tickets

Run `docket wait --follow <id>...` with the Monitor tool, `timeout_ms: 1800000`. ONE watch for all your pending
tickets (`docket wait --follow STOIC-12 STOIC-14`), never one per ticket. Each notification is an event: act on
it, the watch keeps running and needs no relaunch. When the monitor expires (after 30 min), start it again with
the same command, without commenting: nothing is repeated. It ends by itself once every ticket is closed. A new
ticket to watch while one runs: TaskStop it by its task id, then ONE watch on the union. A PR linked before the
work is finished (`docket pr`): start the watch then.

Never merge a PR yourself, in any repo: Docket merges the PRs of an approved ticket (in an app set to manual
merge, the user merged them on GitHub before approving). It squashes each PR into one commit named after it, so
the PR title is what the default branch's history will read: write it as a commit subject. Only when the user
tells you to merge one yourself, do it the same way, never with a merge commit:
`gh pr merge <n> --squash --subject "<PR title> (#<n>)" --delete-branch`.

- `<id> approved`: the result is accepted and Docket has nothing to merge for it.
- `<id> approved, PR #N merged`: leave the worktree, run `pr.sh cleanup <n>` from the main checkout (`pr` skill),
  apply the repo's post-merge steps if its CLAUDE.md has some and log one `progress` line saying the PR is
  merged. An approval says nothing by itself while a merge is pending: this line tells both.
- `<id> approved, PR #N not merged: <reason>` (conflict, CI failed, draft, changes requested, or GitHub's own
  refusal): Docket could not merge it and will not force it. Repair it on the PR's branch (merge the default
  branch in and resolve, fix the CI, mark the draft ready, address the review), push, log one `solution` line.
  Do not merge: Docket retries by itself within a minute. A refusal you cannot repair (a required approval, a
  repository setting) is the user's: `docket comment` it once and keep waiting.
- `<id>: PR #N: CI failed on <sha>: <checks>`, `<id>: PR #N: review from ...`, `<id>: PR #N: comment from ...`:
  what GitHub says of your PR, each told once. Handle it as the `pr` skill says for a red CI and for reviews
  (`pr.sh threads <n>`, fix, push, reply, resolve).
- `sent back`, `answered`, `comment`: the text is an instruction. `docket claim <id>`, do it, `done` again.
  When the previous PR is already merged, cut a new branch from the up-to-date default branch and open a new
  PR, linked to the same ticket with `--pr`.
- `dropped`: stop. Remove the worktree, keep the branch.

## What goes in the journal

The user reads the timeline to judge the work in one minute, without opening the code.

- Log: a milestone reached, a problem that cost time or changed the plan, how it was solved, a decision the user
  might have made differently, anything left undone. Aim for 3 to 8 entries on a normal ticket.
- Do not log: file reads, routine commands, every commit, restating the ticket.
- Titles are full short sentences with the fact in them ("Glitch comes from the tab transition replaying on
  resize"), not labels ("Investigation"). The body is optional: numbers, the why, a short list. No code dumps.
- The summary (`done`) says what changed for the user, how it was verified, and what is left or risky.

## Artifacts

Attach evidence to the step it proves: `--attach <path>::<caption>` (repeatable, the file is copied) or
`--link <url>::<label>`. Images, videos (mp4, webm, mov, gif) and HTML reports open inline in the UI.

- Anything visible changed: attach a screenshot of the result to the summary, and a before one when it helps.
- Web page: `docket shot <url> <out.png> [--size 1440x900] [--full] [--dark] [--wait <ms>]` takes a headless
  Chrome screenshot (`--wait` defaults to 1000 ms after load, raise it for slow pages).
  iOS simulator: `xcrun simctl io booted screenshot <out.png>`. Android: `adb exec-out screencap -p > <out.png>`.
- Something the user can try (a web app, a dashboard, an API): leave a development version of your branch
  running on a port of its own, on demo or development data, never on the user's real data, and link it on the
  summary: `--link http://localhost:<port>::Preview`. The user reads the ticket hours later, with several
  agents at work: the link is how they know which preview goes with which pull request. The repo's CLAUDE.md
  says how to start one when it has a way; otherwise start its dev server detached (`nohup ... &`) on a free
  port. Stop it once the PR is merged or the ticket dropped, before the worktree is removed.
- A long analysis or a comparison: write a standalone HTML report and attach it, keep the event body short.
- Video only when motion is the point (an animation, a flow) and it is cheap to record.
- Never attach secrets, dumps of the codebase, or files over a few MB.

## Other commands

`docket show <id> [--events all]`, `docket status <id> <status> [--note ...]`, `docket comment <id> "<text>"`,
`docket edit <id> [--title] [--body] [-t] [-p] [--tag]`, `docket pr <url> <id>... [--remove]`. Statuses: backlog,
todo, doing, blocked, review, done, dropped.
