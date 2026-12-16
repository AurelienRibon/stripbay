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
  <a href="https://aurelienribon.github.io/stripbay/">Website</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#documentation">Documentation</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/tickets-dark.png">
  <img src="docs/images/tickets.png" alt="The page of an app in Stripbay: its tickets by status. Three are ready for review with their Approve button, one waits for an answer, and four have an agent at work: one asks to run a command, one stopped on an error.">
</picture>

## Why

Starting ten agents is the easy part. Keeping up with them is what wears you out: each one lives in its own terminal,
behind pages of tool calls, diffs and logs, and when one stops to ask you something, you scroll up to find what it was
doing.

Stripbay cuts the scrolling out. Every task is a ticket, and each agent keeps a short journal on its ticket: what it
found, the problems it hit, the decisions it made, the questions it has for you, and at the end a summary with proof.
That is what you read. The rest stays in the terminal, one click away when you want it.

## A tour

<p align="center">
  <img src="docs/images/request.png" width="600" alt="The timeline of a ticket: a problem, a step forward, a comment of the owner, then on a yellow ground the request of the agent to run three commands, each one explained, with its risk and the Refuse and Allow buttons.">
</p>

- **[The journal, not the scrollback][journal].** Agents write a short timeline on their ticket, with screenshots and
  reports on the step they prove. An afternoon of work reads in a minute.
- **[Risky commands, in plain words][requests].** A command that auto mode refuses comes to its ticket explained: what
  it does, why the agent wants it, what it risks. Allow that exact call, or refuse it.
- **[A question comes with its context][questions].** An agent asks on its ticket and waits. Answer in a sentence, it
  picks up where it stopped.
- **[Review with proof, merge in one click][review].** A summary, its evidence, its pull requests and their CI.
  Approve, and Stripbay merges and tidies up.
- **[From a few words to an agent at work][launch].** Type a ticket or dictate it, pick a model, press Enter. Each
  agent works in a git worktree of its own.
- **[Every agent on your Mac][agents].** All your Claude Code sessions on one page, the ones that need you first.

The [website][site] shows each of them at work, and how Stripbay is made.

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
| [Website](docs/site.md)                  | The public site: its files, its images, how it is published            |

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

[site]: https://aurelienribon.github.io/stripbay/
[journal]: https://aurelienribon.github.io/stripbay/#journal
[requests]: https://aurelienribon.github.io/stripbay/#requests
[questions]: https://aurelienribon.github.io/stripbay/#questions
[review]: https://aurelienribon.github.io/stripbay/#review
[launch]: https://aurelienribon.github.io/stripbay/#launch
[agents]: https://aurelienribon.github.io/stripbay/#agents
