# Docket

A local, single-user ticket manager for running many Claude Code sessions in parallel across several apps.

Tickets (bugs, features, ideas, chores) live per app. Agents use the `docket` CLI to pick a ticket, claim it and
journal their major steps (progress, problems, solutions, decisions, questions, final summary) with artifacts
attached: screenshots, videos, HTML reports, links. The owner follows everything in a web UI.

```
 Claude Code sessions ──docket CLI──┐
                                     ├──> ~/.docket/docket.db (SQLite, WAL) + artifacts/
 Browser ──── docket serve (API) ───┘
```

The CLI works without the server: both use the same core library on SQLite, and writes are safe across
concurrent processes.

## Install

Requires [Bun](https://bun.sh) 1.3.

```sh
bun install
ln -sf "$PWD/bin/docket" ~/.local/bin/docket   # any directory in PATH
docket app add stoic --name STOIC --prefix STOIC --path ~/Dev/stoic
```

## Commands

`docket help` is the full reference (written for agents), `docket help <command>` shows one entry.

| Command                                                           | What it does                                          |
| ----------------------------------------------------------------- | ----------------------------------------------------- |
| `docket apps`                                                     | List apps with open ticket counts                     |
| `docket app add <key> --name <n> --prefix <P> [--path <dir>]...`  | Register an app (paths infer the app from the cwd)    |
| `docket app edit <key> [--name] [--color] [--path]... [--desc]`   | Edit an app (`--path` replaces the list)              |
| `docket add [app] "<title>" [-t type] [-p priority] [--body]`     | Create a ticket                                       |
| `docket list [app] [-t] [-s a,b] [--tag] [--search] [--all]`      | List tickets, open ones by default                    |
| `docket show <id> [--events N\|all]`                              | Ticket, timeline and artifact paths                   |
| `docket next [app] [-t type] [--claim]`                           | First todo ticket by priority, optionally claimed     |
| `docket claim <id> [--force]`                                     | Move to doing for the current session                 |
| `docket log <id> <kind> "<title>" [--attach f::caption]...`       | Journal a step: progress, problem, solution, decision |
| `docket ask <id> "<question>"`                                    | Ask the owner, the ticket goes to blocked             |
| `docket done <id> "<summary>"`                                    | Final summary, the ticket goes to review              |
| `docket status <id> <status> [--note]`                            | Set the status                                        |
| `docket edit <id> [--title] [--body] [-t] [-p] [--tag]... [--pr]` | Edit fields                                           |
| `docket comment <id> "<text>"`                                    | Comment on the timeline                               |
| `docket rm <id> --yes`                                            | Delete a ticket and its artifacts                     |
| `docket serve [--port n]`                                         | Run the web UI and API (port 7878 or `$DOCKET_PORT`)  |
| `docket open [<id>\|<app>]`                                       | Open the UI, starting the server in the background    |

Read commands accept `--json`. Writes are authored by `agent` when `CLAUDE_CODE_SESSION_ID` is set (Claude Code
sets it), by `user` otherwise. Agent writes also record the session, its cwd and git branch on the ticket.

## Where data lives

```
$DOCKET_HOME (default ~/.docket)
├── docket.db                     SQLite: apps, tickets, events, artifacts, sessions
├── artifacts/<ticketId>/<file>   copies of attached files, named <eventId>-<name>
└── server.log                    output of the server started by `docket open`
```

## Development

```sh
bun test            # each test uses its own temporary DOCKET_HOME
bun run typecheck
bun run format
bun run serve       # API on http://localhost:7878, UI from web/dist when built
```

Layout: `src/core` (data model in `types.ts`, schema in `schema.sql`, store modules), `src/cli` (one file per
command group), `src/server` (HTTP API, SSE stream, artifacts and static files), `web/` (UI, built to `web/dist`).
