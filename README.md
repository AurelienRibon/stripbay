<p align="center">
  <img src="web/public/favicon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">Stripbay</h1>

<p align="center">
  <b>Keep dozens of tasks going with Claude agents.</b>
</p>

<p align="center">
  A free, open-source Mac app. Each Claude session is <b>a ticket</b>, whether it writes code or audits your costs.
  Only <b>the important bits</b> reach you.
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

<p align="center">
  <b><a href="https://aurelienribon.github.io/stripbay/">See it at work on the website</a></b>
</p>

## Get started

1. **Download** the [latest release](https://github.com/AurelienRibon/stripbay/releases/latest).
2. **Install it**: open the disk image and drag Stripbay to Applications.
3. **Create an app** for your project, and give it a folder. It can hold code, or only documents. That's it: type a
   ticket and click Start, or ask Claude to add tickets for you.

It needs macOS 13.3 or later on Apple Silicon, with git and [Claude Code](https://claude.com/product/claude-code).
Stripbay checks them when it opens, and gives the command for anything missing. The
[GitHub CLI](https://cli.github.com) is optional, for pull requests on GitHub, and so is the
[GitLab CLI](https://docs.gitlab.com/cli/), for merge requests on GitLab.

## Built for agents first

Stripbay was designed for agents first. What you do in the app, an agent does with the
[`stripbay` command](docs/cli.md).

- **They already know how.** Stripbay installs its skill for all your Claude Code sessions.
- **It costs few tokens.** The skill is short, and the commands print plain text.
- **They add tickets**, and launch other agents on them.
- **They work together.** An agent can wake the agent of another ticket and ask it for something.

Two things stay yours: approving the work, and allowing a command that auto mode blocked.

## What it does on your Mac

Stripbay runs agents in the folders you give it. The tables list what it touches.

| Where                       | What                                                                  |
| --------------------------- | --------------------------------------------------------------------- |
| `~/.stripbay`               | The database, the attached files, a backup a day, your settings       |
| `~/.claude/skills/stripbay` | The skill agents read to work with Stripbay                           |
| `~/.local/bin/stripbay`     | A link to the command                                                 |
| Your repositories           | One worktree per ticket, on a branch of its own                       |
| Claude Code                 | Agents in the background, in auto mode, even after you quit Stripbay  |
| GitHub, with your `gh`      | Branches pushed, pull requests opened, squash-merged when you approve |
| GitLab, with your `glab`    | The same, with merge requests                                         |
| After a merge               | The worktree removed, your checkout of main fast-forwarded if clean   |
| The network                 | Its server listens on `127.0.0.1` only                                |

| It talks to       | For                                                                        |
| ----------------- | -------------------------------------------------------------------------- |
| Claude            | The agents, the chat and the ticket rewrite, on your own login. No API key |
| GitHub            | Pull requests, and its own updates once a day                              |
| GitLab            | Merge requests, only where `glab` is logged in                             |
| Mistral or OpenAI | Dictation, only if you add a key                                           |
| The author        | Nothing. No account, no telemetry                                          |

## Documentation

| Page                                     | What is in it                                                          |
| ---------------------------------------- | ---------------------------------------------------------------------- |
| [Commands](docs/cli.md)                  | The `stripbay` command, and how an agent listens to you while it works |
| [Pull requests](docs/pull-requests.md)   | Who opens, watches, merges and tidies up, on GitHub, GitLab or neither |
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
