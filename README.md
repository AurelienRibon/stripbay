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
| `docket done <id> "<summary>" [--pr <url>]`                       | Final summary, the ticket goes to review              |
| `docket wait <id>... [--since <eventId>] [--timeout <min>]`       | Wait until the owner acts on the tickets, print it    |
| `docket status <id> <status> [--note]`                            | Set the status                                        |
| `docket edit <id> [--title] [--body] [-t] [-p] [--tag]... [--pr]` | Edit fields                                           |
| `docket comment <id> "<text>"`                                    | Comment on the timeline                               |
| `docket rm <id> --yes`                                            | Delete a ticket and its artifacts                     |
| `docket serve [--port n]`                                         | Run the web UI and API (port 7878 or `$DOCKET_PORT`)  |
| `docket open [<id>\|<app>]`                                       | Open the UI, starting the server in the background    |
| `docket shot <url> <out.png> [--size WxH] [--full] [--dark]`      | Screenshot a web page with a headless browser         |
| `docket service install\|uninstall\|status [--label <l>]`         | Keep the server running with launchd (macOS, opt-in)  |

`docket shot` uses `$DOCKET_BROWSER` when set, else the newest Playwright `chrome-headless-shell`
(`bunx playwright install chromium-headless-shell`), else Chrome, Chromium, Brave or Edge from `/Applications`. Full
browser builds can hang in headless mode on some macOS versions: the headless shell is the reliable choice, and a run
that hangs is killed after 20 seconds.

A ticket in `doing` belongs to the session that claimed it. While that session runs, other sessions can comment on
the ticket, but `claim`, `log`, `ask`, `done` and `status` are refused (`--force` overrides, for when the user asks for
a takeover). The user is never refused. A value starting with `-` goes last, after the options and `--`:
`docket add loto -t chore -- "-50% load time"`. `--body -` reads the body from stdin.

Read commands accept `--json`. Writes are authored by `agent` when `CLAUDE_CODE_SESSION_ID` is set (Claude Code
sets it), by `user` otherwise. Agent writes also record the session, its cwd and git branch on the ticket.

`docket wait` tells an agent what the owner did: run in the background after `done` or `ask`, it checks the database
every 2 seconds (no server needed) and exits as soon as the owner approves, sends back, answers, comments on or drops
one of the tickets, one line per action. Its last line is the command to run it again with `--since`, so nothing is
reported twice. It gives up after 110 minutes by default (`--timeout`), printing that same line.

## Keep the UI up

`docket service install` registers the server as a macOS LaunchAgent (`~/Library/LaunchAgents/dev.docket.server.plist`):
it starts at login and launchd restarts it if it stops. It keeps `DOCKET_HOME` and `DOCKET_PORT` when they are set and
logs to `$DOCKET_HOME/server.log`. Stop a server started by `docket open` first, install refuses a busy port.
`docket service status` tells whether it is loaded and answering, `docket service uninstall` removes it.

## Where data lives

```
$DOCKET_HOME (default ~/.docket)
├── docket.db                     SQLite: apps, tickets, events, artifacts, sessions
├── artifacts/<ticketId>/<file>   copies of attached files, named <eventId>-<name>
├── backups/docket-<date>.db      daily snapshots of docket.db, the 7 most recent
├── server.log                    output of the server started by `docket open`
└── .env                          optional, `ANTHROPIC_API_KEY=...` for the quick add rewrite
```

The server writes a backup when it starts, then once a day while it runs (`VACUUM INTO`, consistent even during
writes). To restore one, stop the server and copy it over `docket.db` (remove `docket.db-wal` and `docket.db-shm`).
Artifact files are not in the snapshots.

## Web UI

`docket serve` and `docket open` serve the UI from `web/dist`: build it once with `bun run build:web`.

| Page     | Path       | What it is for                                                       |
| -------- | ---------- | -------------------------------------------------------------------- |
| Overview | `/`        | Questions to answer and work to review, sessions at work, activity   |
| App      | `/a/<key>` | Tickets of one app by status, quick add, filters                     |
| Ticket   | `/t/<id>`  | Timeline with artifacts, sessions and resume commands, review action |

Apps are created from the `+` next to Apps in the sidebar and edited from their page header, or with `docket app`.
The eye at the bottom of the sidebar hides private apps (`--private`, or Private in the app dialog), for screenshots.
The quick add bar of an app takes a line typed in a hurry: the ticket is created at once, then Claude Sonnet turns the
line into a short title and a description, a moment later and only if the ticket was not edited meanwhile. The typed
line stays in the timeline. It needs `ANTHROPIC_API_KEY` in `$DOCKET_HOME/.env` (a file rather than an exported
variable, which Claude Code would pick up too); without it, tickets stay as typed.
Keys: `c` new ticket, `/` search, `j` `k` and Enter to move through lists, `Esc` closes an overlay or goes back,
`g` then `o` for the overview. The page refreshes itself when anything is written, from the UI or the CLI.

## Development

```sh
bun test            # each test uses its own temporary DOCKET_HOME
bun run typecheck   # and bun run typecheck:web for the UI
bun run format
bun run serve       # API on http://localhost:7878, UI from web/dist when built
```

Working on the UI, against demo data rather than `~/.docket`:

```sh
(cd web && bun install)
DOCKET_HOME=/tmp/docket-demo bun scripts/seed-demo.ts   # wipes that dir, then seeds 6 apps and 25 tickets
DOCKET_HOME=/tmp/docket-demo CLAUDE_CONFIG_DIR=/tmp/docket-demo/claude DOCKET_PORT=7879 docket serve
DOCKET_PORT=7879 bun run dev:web                         # Vite with hot reload, proxies /api and /artifacts
                                                         # (DOCKET_PORT is required: never 7878 by accident)
```

Overlays are query parameters, handy for screenshots: `?new=<app>`, `?new-app=1`, `?edit-app=<key>`,
`?media=<artifact id>`, `?report=<artifact id>`, and `?theme=dark` forces a theme for one page load.

Layout: `src/core` (data model in `types.ts`, schema in `schema.sql`, store modules), `src/cli` (one file per
command group), `src/server` (HTTP API, SSE stream, artifacts and static files), `web/` (Vue 3 UI, built to
`web/dist`: `views` per route, `overview`, `app` and `ticket` for their parts, shared `components`, `composables`
for live data and state, `styles/tokens.css` for the design tokens), `scripts/seed-demo.ts` (demo data).
