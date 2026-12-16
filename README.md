<p align="center">
  <img src="web/public/favicon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">Stripbay</h1>

<p align="center">
  <b>Run a dozen Claude Code agents at once. Read only what needs you.</b>
</p>

<p align="center">
  A free, open source Mac app. Each task is a ticket, and each agent reports on its ticket, not in a terminal.
</p>

<p align="center">
  <a href="https://github.com/AurelienRibon/stripbay/releases/latest">Download for Mac</a> ·
  <a href="#a-tour">Tour</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#documentation">Documentation</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/tickets-dark.png">
  <img src="docs/images/tickets.png" alt="The page of an app in Stripbay: its tickets by status. One is ready for review with its Approve button, one waits for an answer, and two have an agent at work, one of them with a request.">
</picture>

## Why

Starting ten agents is the easy part. Keeping up with them is what wears you out.

Each agent lives in its own terminal, behind pages of tool calls, diffs and logs. One of them stops to ask you
something. What was it doing again? You scroll up to find what you asked for, what it tried, why it is stuck. You
answer, move to the next terminal, and do it all over. A few rounds of that and your head is full, before you have done
any thinking of your own.

Stripbay cuts the scrolling out. Every task is a ticket, and each agent keeps a short journal on its ticket: what it
found, the problems it hit, the decisions it made, the questions it has for you, and at the end a summary with proof.
That is what you read. The rest stays in the terminal, one click away when you want it.

So you run many more tasks in parallel, and still know where each one stands.

> The name comes from air traffic control. A strip bay is the rack where a controller keeps one paper strip per
> aircraft, so they can follow dozens of flights without holding them all in their head.

## A tour

### A question comes with its context

When an agent needs a decision, it asks on its ticket and waits. You get the question with the last steps of its
journal, so you know what it was in the middle of without opening its terminal. Answer in a sentence: the agent gets
your words and picks up where it stopped.

<p align="center">
  <img src="docs/images/answer.gif" width="748" alt="A question is picked in the rack of what needs you, its sheet shows the last steps of the agent, an answer is typed and sent, and its strip leaves the rack.">
</p>

### The journal, not the scrollback

As they work, agents write a short timeline on their ticket: progress, problems, solutions, decisions. Screenshots,
GIFs and reports sit on the step they prove. An afternoon of work reads in a minute, and a
month later you still know why it was done that way.

<p align="center">
  <img src="docs/images/timeline.png" width="600" alt="The timeline of a ticket: progress, a decision, a problem and its solution, a first draft with its screenshot, then a question of the agent and the answer it got.">
</p>

### Review with proof, merge in one click

Finished work comes back as a summary: what changed, how it was verified, what is left or risky. It comes with the
evidence, and with its pull requests, their CI and their reviews. Approve, and Stripbay merges the pull request once
its CI is green, then removes the worktree and its branches, and fast-forwards your checkout if it is on main and
clean. A conflict or a failed check waits for a fix: nothing is forced. Write a comment instead, and the agent carries
on with it.

<p align="center">
  <img src="docs/images/review.png" alt="A ticket ready for review: the summary of the agent, two screenshots, two pull requests with CI passing, and the Approve and merge button.">
</p>

### Risky commands, in plain words

Agents run in Claude Code's auto mode, which blocks the commands it finds risky. When an agent Stripbay launched gets
one refused, it does not die in a terminal nobody watches. It comes to your list in plain words: what it does, why the
agent wants it, what it risks. Allow that exact call, or refuse it and the agent goes on without it.

<p align="center">
  <img src="docs/images/request.png" width="700" alt="A request of an agent: why it wants to run three commands, what they risk, each command explained, and the Refuse and Allow buttons.">
</p>

### From a few words to an agent at work

Type a ticket the way you would say it, or dictate it. Pick a model, press Enter. Stripbay turns your words into a
title and a description, and starts a Claude Code agent in the background, in a git worktree and on a branch of its
own, so ten of them work side by side without touching each other's files.

<p align="center">
  <img src="docs/images/launch.gif" alt="A ticket is typed in the bar of an app, an agent is picked, and the ticket lands in Doing with its agent at work.">
</p>

### Every agent on your Mac

The Agents page lists every Claude Code session on your Mac, including the ones you started in a terminal. For each:
its state, its ticket and last step, its model, context size and branch. The ones that need you come first.

<p align="center">
  <img src="docs/images/agents.png" alt="The Agents page: three agents that need attention, then five at work, each with its model, its ticket, its last step and its branch.">
</p>

### And also

- **Notifications** when an agent asks, makes a request or hands its work over, and the count of what needs you on
  the Dock icon.
- **A chat** for what is not worth a ticket: "schedule this one for Monday", "where do we stand on the import?".
- **Tickets that start at a set time**, for the check that only makes sense tomorrow morning.
- **Instructions per app**, like a `CLAUDE.md` kept out of the repository: what its agents must know, and what they
  may do without asking.
- **Pinned evidence**: keep a report or a screenshot on the page of its app, after its ticket is closed.

## How it works

```
 you ────── Stripbay.app ─────────────┐
            menu bar icon, window     │
                                      ├──▶ ~/.stripbay
 agents ─── stripbay command ─────────┘    one SQLite database, the attached files
            Claude Code + a skill
```

Stripbay is two halves over one local database. For you, a Mac app. For agents, a `stripbay` command and a skill that
teaches Claude Code how to use it: take a ticket, journal the steps that matter, ask when stuck, hand the work over
with a pull request. No Stripbay account, no Stripbay cloud: your tickets live in that database, on your Mac.

The ticket is the unit of work, not the session. It keeps its sessions, its journal, its evidence and its pull
requests together, however many agents worked on it.

Stripbay is built with Stripbay: the pull requests of this repository come from agents working on its tickets.

## Get started

1. **Download** the disk image of the [latest release](https://github.com/AurelienRibon/stripbay/releases/latest)
   (macOS 13.3 or later, Apple Silicon) and drag Stripbay to Applications. It is signed and notarized, and updates
   itself (it asks first).
2. **Open it.** The welcome page checks your Mac and gives the command for anything missing: git, a recent Claude Code
   and the [GitHub CLI](https://cli.github.com), the last two logged in.
3. **Create an app**: a project you work on, with the folder of its code.
4. **Hand it a ticket**: type it, pick a model, press Enter.

Prefer the terminal? Stripbay installs its skill for all your Claude Code sessions. In the folder of your app, tell
Claude: `Use the stripbay skill: take the next ticket.` Such a session journals and asks on its ticket like the
others, but the commands auto mode refuses it stay in its terminal.

To run it from the sources instead, see [Development](docs/development.md).

## What it does on your Mac

Stripbay runs agents on your code: you should know what it touches.

| Where                       | What                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `~/.stripbay`               | The database, the attached files, a backup a day, your settings                                                |
| `~/.claude/skills/stripbay` | The skill agents read to work with Stripbay                                                                    |
| `~/.local/bin/stripbay`     | A link to the command                                                                                          |
| Your repositories           | One worktree per ticket in `.claude/worktrees/`, on a branch of its own                                        |
| Claude Code                 | Agents started in the background, in auto mode. They keep running when you quit Stripbay                       |
| GitHub, with your `gh`      | Branches pushed, pull requests opened, reviews answered by the agents, squash-merged when you approve          |
| After a merge               | The worktree and its branches removed, your checkout fast-forwarded if it is on main and clean. Nothing forced |
| The network                 | Its server listens on `127.0.0.1` only                                                                         |

An app can be set to merge by hand: Stripbay then merges nothing, and waits for you to do it on GitHub.

| It talks to       | For                                                                                     | How                                                    |
| ----------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Claude            | The agents, the chat, rewriting tickets, explaining commands, concluding closed tickets | The `claude` command, on your own login. No API key    |
| GitHub            | Pull requests, and its own updates once a day                                           | Your `gh`, and the releases of this repository         |
| Mistral or OpenAI | Dictation, only if you add a key                                                        | The recording goes to the one you chose, with your key |
| The author        | Nothing                                                                                 | No account, no telemetry                               |

## Good to know

- It runs Claude Code and nothing else. Agents count against your own Claude plan.
- It is made for one person on one Mac: no team, no sync.
- Agents work unattended, in Claude Code's auto mode: your account needs to have it. Stripbay shows you what they
  do. It is not a sandbox.
- Pull requests need GitHub. For a repository hosted elsewhere, or with no remote, Stripbay merges the work into its
  local default branch when you approve.

## Documentation

| Page                                     | What is in it                                                          |
| ---------------------------------------- | ---------------------------------------------------------------------- |
| [Commands](docs/cli.md)                  | The `stripbay` command, and how an agent listens to you while it works |
| [Pull requests](docs/pull-requests.md)   | Who opens, watches, merges and tidies up, with or without GitHub       |
| [Web UI](docs/web-ui.md)                 | Every page and what it does: quick add, dictation, launches, the chat  |
| [Stripbay.app](docs/mac-app.md)          | The menu bar, the window, notifications, building the app, its updates |
| [Journal](docs/journal.md)               | What the server does by itself, and the problems it meets              |
| [Where data lives](docs/data.md)         | The files of `~/.stripbay`, backups and how to restore one             |
| [Development](docs/development.md)       | Running from the sources, tests, demo data, the images of this page    |
| [Staying on main](docs/self-update.md)   | A clone that follows `origin/main` by itself                           |
| [Releasing a version](docs/releasing.md) | How a version is built, signed and published                           |
| [Changelog](CHANGELOG.md)                | The main changes of each version                                       |

## Contributing

Pull requests are welcome. On your first one, a bot asks you to sign the [Contributor License Agreement](CLA.md) by
posting a comment. You only do it once. You keep the copyright of your work, and the maintainer keeps the option to change Stripbay's
license later.

## License

Copyright (C) 2026 Aurelien Ribon

Stripbay is free software under the [GNU Affero General Public License v3.0 or later](LICENSE) (`AGPL-3.0-or-later`).
Use it, fork it, change it. If you distribute a modified version, or let others use one over a network, you must
make its source available to them under the same license.

Stripbay is an independent project, not affiliated with Anthropic. Claude and Claude Code are trademarks of Anthropic.
