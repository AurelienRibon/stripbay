<p align="center">
  <img src="web/public/favicon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">Stripbay</h1>

<p align="center">
  <b>Keep dozens of tasks going with Claude agents.</b>
</p>

<p align="center">
  Stripbay is a free, open source Mac app. Each task is a ticket. The ticket shows what its agent did, what it
  produced and what it needs from you.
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

Each Claude Code session runs in a terminal tab. Some agents **wait days** for your answer. To see what an agent did,
you **scroll back** through its output.

Stripbay gives each task a **ticket**. On the ticket, you read the agent's **short journal** and open its screenshots,
reports and pull requests.

## A tour

<p align="center">
  <img src="docs/images/request.png" width="600" alt="The timeline of a ticket: a problem, a step forward, a comment of the owner, then on a yellow ground the request of the agent to run three commands, each one explained, with its risk and the Refuse and Allow buttons.">
</p>

- **[All your projects in one window][projects].** Each project is an app with its own list of tickets. The sidebar
  lists your apps. Dots of different colors show the status of the tasks in each app.
- **[From launch to merge][launch].** Type a task in the list of a project, pick an agent and click Start. The ticket
  moves to Doing, then to In review. Click Approve to merge it.
- **[Claude rewrites your ticket][rewrite].** Type a task as you would say it, or dictate it. Claude turns it into a
  short title, with the details in a clean description. You save the time of writing titles and formatting
  descriptions.
- **[A journal on each ticket][journal].** As it works, the agent writes short entries on its ticket. It attaches its
  screenshots and reports to them.
- **[Allow or refuse risky commands][requests].** Claude Code's auto mode blocks the commands it finds risky. Stripbay
  shows each one on its ticket. It explains what the command does and what it risks.
- **[Answer an agent's question][questions].** When an agent needs a decision, it asks on its ticket and waits. You can
  answer days later.
- **[Review and merge][review].** When the work is done, the agent writes a summary. Approve merges the pull requests
  once the CI passes.

The [website][site] shows each of them in images.

## Get started

1. **Download** the disk image of the [latest release](https://github.com/AurelienRibon/stripbay/releases/latest)
   (macOS 13.3 or later, Apple Silicon) and drag Stripbay to Applications. It asks before it updates itself.
2. **Open it.** The welcome page checks your Mac and gives the command for anything missing: git, a recent Claude Code
   and the [GitHub CLI](https://cli.github.com). Log in to Claude Code and the GitHub CLI.
3. **Create an app** for each project, and give it the folder of its code.
4. **Add a ticket**, pick an agent and click Start.

You can also work from a terminal. Stripbay installs its skill for all your Claude Code sessions. In the folder of your
app, tell Claude: `Use the stripbay skill: take the next ticket.` That session writes its journal and asks its questions
on its ticket. Its blocked commands show in its terminal only.

To run it from the sources instead, see [Development](docs/development.md).

## What it does on your Mac

Stripbay runs agents on your code. The tables list what it touches.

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
[rewrite]: https://aurelienribon.github.io/stripbay/#rewrite
[projects]: https://aurelienribon.github.io/stripbay/#projects
