# Stripbay

A local, single-user ticket manager for running many Claude Code sessions in parallel across several apps.

Tickets (bugs, features, ideas, chores) live per app. Agents use the `stripbay` CLI to pick a ticket, claim it and
journal their major steps (progress, problems, solutions, decisions, questions, final summary) with artifacts
attached: screenshots, videos, HTML reports, links. The owner follows everything in a web UI.

```
 Claude Code sessions ──stripbay CLI──┐
                                      ├──> ~/.stripbay/stripbay.db (SQLite, WAL) + artifacts/
 Browser ──── stripbay serve (API) ───┘
```

The CLI works without the server: both use the same core library on SQLite, and writes are safe across
concurrent processes.

## Install

Requires [Bun](https://bun.sh) 1.3.

```sh
bun install
ln -sf "$PWD/bin/stripbay" ~/.local/bin/stripbay   # any directory in PATH
stripbay app add storm --name STORM --prefix STORM --path ~/Dev/storm
```

### As Stripbay.app (macOS 13.3 and later, Apple Silicon)

`bun run build:app` writes `build/Stripbay.app`, the app people download: the menu bar host in `Contents/MacOS`, the
binary of Stripbay in `Contents/Helpers` (CLI, server, UI, skill). Copied alone into `/Applications`, it needs neither
Bun nor Xcode. Its server installs the skill and links `~/.local/bin/stripbay` to its binary each time it starts, and
the window opens on the UI, whose Settings page lists what else the machine needs (Claude Code, gh).

| Command                                         | Signed with                                       | For                                                       |
| ----------------------------------------------- | ------------------------------------------------- | --------------------------------------------------------- |
| `bun run build:app --adhoc`                     | nothing (ad hoc), no certificate needed           | tests, previews                                           |
| `bun run build:app`                             | the Developer ID Application of your keychain     | your own Mac                                              |
| `bun run build:app --notarize <profile>`        | the same, then notarized by Apple and stapled     | everyone else                                             |
| `bun run build:app --follow-main`               | your Developer ID, no timestamp nor Sparkle       | your own Stripbay, [rebuilt at each merge](#from-the-app) |
| `bun run build:app --adhoc --updates-key <key>` | nothing (ad hoc), updates signed with another key | the [dry run of a release](#releasing-a-version)          |

`<profile>` is a keychain profile of `xcrun notarytool store-credentials`. The app, its binary and Sparkle run under
the hardened runtime, the binary with the JIT rights Bun needs.

The app updates itself with [Sparkle](https://sparkle-project.org), from the GitHub Releases of Stripbay
(`src/desktop/product.ts` names the feed and its public key). The build downloads Sparkle at the version
`src/desktop/sparkle.ts` pins, checks its checksum and keeps it in `~/Library/Caches/Stripbay`; `--no-updates` leaves
it out, for an app something else keeps up to date.

```
check of the feed, once a day ─▶ "0.2.0 is available" + notes ─▶ click Install Update
   ─▶ downloads the delta when it can ─▶ checks its EdDSA signature ─▶ the app stops its server and quits
   ─▶ Sparkle replaces the app and opens it ─▶ its server starts on the new binary, the command follows its link
```

- Nothing installs without a click. Found by the daily check while the app runs, a new version waits in the menu
  bar ("Install Stripbay 0.2.0…") and in a notification instead of a window behind the others.
- Check for Updates… in the menu of the menu bar icon looks now.
- The new version is in place before anyone knows whether its server starts: one that does not start says so, with
  the releases page, where the previous version stays. The database has a backup a day in `~/.stripbay/backups`.

### Releasing a version

A version goes out from the owner's Mac: the Developer ID certificate and the EdDSA key of the updates (account
`stripbay` of Sparkle's `generate_keys`) never leave its keychain.

1. In a pull request, bump `version` in `package.json` (the app takes its version there) and write its notes under
   `## 0.2.0` in `CHANGELOG.md`: the main changes, in words for the people who use Stripbay.
2. Once it is merged, from a checkout at `origin/main`, see what would go out: `bun scripts/release.ts 0.2.0 --dry-run`.
3. Publish it: `bun scripts/release.ts 0.2.0 --notarize <profile>`. The keychain asks once to let `generate_appcast`
   use the key.

```
build from a worktree of the commit ─▶ sign (Developer ID) ─▶ disk image ─▶ notarize + staple
   ─▶ appcast.xml + a delta from each of the 5 previous versions, all signed (EdDSA)
   ─▶ draft release, each file checked on GitHub ─▶ published as the latest ─▶ releases/latest/download/appcast.xml
```

|            | `--dry-run`                                           | `--notarize <profile>`                                 |
| ---------- | ----------------------------------------------------- | ------------------------------------------------------ |
| App        | ad hoc                                                | Developer ID, notarized and stapled                    |
| Disk image | not signed                                            | Developer ID, notarized and stapled                    |
| Updates    | signed with a key of its own                          | signed with the keychain's, checked against the app's  |
| GitHub     | reads the releases                                    | a draft, checked, then published                       |
| Refuses    | a version not in package.json, published or not newer | the same, a checkout behind origin/main, a stale draft |
|            | or without notes in CHANGELOG.md                      |                                                        |

- The deltas update from the disk images of the previous versions, downloaded from their releases: nothing to keep.
- The notes are the section of the version in `CHANGELOG.md`: the body of its release on GitHub, and the window
  Sparkle shows before it installs it (in HTML, each `#123` linked to its pull request). One line per paragraph and
  item, which Prettier keeps: GitHub breaks the line at each newline of a release.
- Everything it makes stays in `build/release-<version>` (`--out` for another folder).
- A draft that fails on the way is deleted, and `releases/latest/download/appcast.xml` never names a missing file. A
  published version cannot be taken back cleanly: dry-run first.

## Commands

`stripbay help` is the full reference (written for agents), `stripbay help <command>` shows one entry.

| Command                                                            | What it does                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------- |
| `stripbay apps`                                                    | List apps with open ticket counts                       |
| `stripbay app add <key> --name <n> --prefix <P> [--path <dir>]...` | Register an app (paths infer the app from the cwd)      |
| `stripbay app edit <key> [--name] [--color] [--path]...`           | Edit an app (`--path` replaces the list)                |
| `stripbay app edit <key> --manual-merge\|--auto-merge`             | Who merges the app's pull requests: you, or Stripbay    |
| `stripbay app edit <key> [--key <k>] [--prefix <P>]`               | Rename an app, its tickets take the new prefix          |
| `stripbay add [app] "<title>" [-t type] [-p priority] [--body]`    | Create a ticket, `--start-at` schedules its agent       |
| `stripbay list [app] [-t] [-s a,b] [--tag] [--search] [--all]`     | List tickets, open ones by default                      |
| `stripbay show <id> [--events N\|all]`                             | Ticket, timeline and artifact paths                     |
| `stripbay next [app] [-t type] [--claim]`                          | First todo ticket by priority, optionally claimed       |
| `stripbay claim <id>... [--force]`                                 | Take the tickets, then listen to the owner on them      |
| `stripbay log <id> <kind> "<title>" [--attach f::caption]...`      | Journal a step: progress, problem, solution, decision   |
| `stripbay blocked <id> "<question>"`                               | Ask the owner, the ticket goes to blocked               |
| `stripbay request <id> "<need>"`, `--close <e123> ["<note>"]`      | Call the owner for one thing, the work goes on          |
| `stripbay done <id> "<summary>" [--pr "<title>\n\n<description>"]` | Push, open the PR, the ticket goes to review            |
| `stripbay resolve <thread>... ["<reply>"]`                         | Answer review threads of a PR and resolve them          |
| `stripbay pr <url> <id>... [--remove]`                             | Link a pull request opened outside `stripbay done`      |
| `stripbay status <id> <status> [--note]`                           | Set the status                                          |
| `stripbay edit <id> [--title] [--body] [-t] [-p] [--tag]...`       | Edit fields, `--start-at <time>\|none` too              |
| `stripbay comment <id> "<text>"`                                   | Comment on the timeline                                 |
| `stripbay launch <id> [--model] [--effort]`                        | Start an agent on the ticket now                        |
| `stripbay pin <id> <artifact>...`                                  | Keep artifacts of a ticket on the page of its app       |
| `stripbay rm <id> --yes`                                           | Delete a ticket and its artifacts                       |
| `stripbay serve [--port n]`                                        | Run the web UI and API (port 7878 or `$STRIPBAY_PORT`)  |
| `stripbay open [<id>\|<app>]`                                      | Open the UI in Stripbay.app, starting the server if off |
| `stripbay shot <url> <out.png> [--size WxH] [--full] [--dark]`     | Screenshot a web page with a headless browser           |
| `stripbay clip <url> <out.gif> [--selector <s>] [--schemes both]`  | Film the animations of a web page into a looping GIF    |
| `stripbay service install\|uninstall\|status`                      | Open Stripbay.app at login, in the menu bar (opt-in)    |
| `stripbay doctor [--json]`                                         | Check what Stripbay needs, each problem with its fix    |

`stripbay clip` freezes the animations of the page (CSS animations and transitions, Web Animations) and plays them
frame by frame, so the GIF is smooth whatever the capture speed. `--before <js>` reaches the state to film,
`--schemes both` puts light and dark side by side. The GIF is encoded in JavaScript, no ffmpeg needed.

`stripbay shot` and `stripbay clip` use `$STRIPBAY_BROWSER` when set, else the newest Playwright `chrome-headless-shell`
(`bunx playwright install chromium-headless-shell`), else Chrome, Chromium, Brave or Edge from `/Applications`. Full
browser builds can hang in headless mode on some macOS versions: the headless shell is the reliable choice, and a run
that hangs is killed after 20 seconds.

A ticket belongs to the session that claimed it, while it is in `doing` and that session runs, or while that
session listens on it (below). Other sessions can comment on the ticket, but `claim`, `log`, `blocked`, `request`, `done`,
`status` and `pr` are refused (`stripbay claim --force` takes the ticket over, for when the user asks for it). The user is never refused. A value starting with `-` goes last, after the options and `--`:
`stripbay add luck -t chore -- "-50% load time"`. `--body -` reads the body from stdin.

Read commands accept `--json`. Writes are authored by `agent` when `CLAUDE_CODE_SESSION_ID` is set (Claude Code
sets it), by `user` otherwise, and in the session of the chat of the web UI, which acts for the owner. Agent writes also record the session, its cwd and git branch on the ticket.

For an agent, `stripbay claim <id>...` does not return: it takes the tickets, prints those new to its session, then
listens. It checks the database every 2 seconds and prints one line per action of the owner (he comments, sends back,
answers, approves or drops one of the tickets), and what the server journaled of their pull requests (next section),
so an agent needs no watch of its own on GitHub. An agent runs it under Claude Code's Monitor tool, from its first
minute on a ticket: each action is a notification, in the middle of its work too.

```
            stripbay claim            done / blocked            owner comments        approved, merged
 todo ──────────▶ doing ──────────────▶ review / blocked ──────────▶ doing ─ ··· ──────────▶ done
                  └──────────────── the same claim listens all along ─────────────────────┘ ends
```

- A ticket the owner hands back with words (a comment, a send back, an answer) moves to `doing` for the listening
  session at once: he sees them taken, and a ticket in review is not approved while it changes.
- His words reach a session sitting in the background as his own message, not as a notification of its claim.
  Claude Code frames every notification as no input of the user: neither the model nor the classifier of auto mode
  takes a go-ahead from it. Only a prompt given on the command line is a turn of the user, so the claim hands his
  words to the server, which stops the session and resumes it with them (`claude --bg --resume <id> -- <prompt>`).

  ```
   his words ──▶ stripbay claim ──▶ the session sits in the background, ──yes──▶ server: claude stop, then resume
                                    nothing else running?                      with them: a turn of the user
                                          │ no                                 his go-ahead counts
                                          ▼
                                    printed: a notification, no consent
  ```

  In the middle of a turn his answer to a request waits for the turn to end: it is the go-ahead the agent asked
  for. His other words wait for it a minute at most, then come through the claim: a "deploy now" written just
  after an approval, which the agent is still busy with, counts, and a "stop" in a long turn is not held back for
  long. A session in a terminal, or one with commands running in the background, only gets the notification:
  there, a go-ahead counts typed in its conversation.

- A comment in review turns Approve into Continue: the ticket goes back to `doing` for its agent, which does what
  he wrote, then hands it back for review. Where Stripbay has pull requests to merge, Merge & continue sits next to
  it: the owner approves the work, and the agent goes on once the merge is through. His approval stands while the
  agent moves the ticket: only his own status changes withdraw it.
- An agent that needs the owner for one thing only (a command its sandbox refuses, a secret) and can go on with
  the rest makes a request (`stripbay request`). Never for a decision: that is a question (`stripbay blocked`), asked
  once the work that does not depend on it is done, so the owner answers it in one place. With a request, the
  ticket stays where it is and shows a raised hand, in the lists
  and in Needs you. The owner answers it there in words (done on his side, go ahead, or no and why: Send stays off
  until he writes them), and the agent gets them as his message (above). Or he lets the agent do it from its
  session, and the agent closes its request itself (`--close`). Stripbay does not see that approval, so it reminds
  the agent of its open requests, with the command that closes them, each time its claim starts and after each of
  its `log`, `blocked`, `request` and `done`. `done` does not wait for them: the agent hands the ticket over for
  review when it sees fit, and its open requests go along for the owner.
- A tool call that the auto mode of Claude Code refuses to an agent Stripbay launched becomes such a request by
  itself, with the exact call and why it was refused: Allow lets that very call through when the agent makes it
  again, for that session while the ticket is open, and Refuse tells it to go on without. Auto mode decides
  everything else as before. Stripbay hears of the calls through the hooks it gives the sessions it launches, which
  post them to the server: a session started in a terminal has none. A few seconds later the request also says
  what it allows in plain words: Claude Sonnet reads the call and the last messages of the session (not the results
  of its tools) and tells what the call does, why the agent makes it, what it risks, and its actions one by one when
  it chains several. The agent spends no token on it, and the call itself stays shown in full: it is what runs.
  It runs on your Claude login, as the ticket rewrite does, and the request reads as before when it fails.
- It remembers what it printed to the session, so starting it again repeats nothing but the open requests, prints
  no ticket again and leaves a ticket in review or blocked where it is.
- A monitor lasts 30 minutes and delivers nothing of what its command prints as it is killed: the claim ends by
  itself after 29, and says whether to start it again. Each restart is a turn of the agent, so a silent ticket
  stops costing any: once its tickets all wait for the owner and nothing happened on them for 10 minutes, the
  claim ends for good instead (after 30 minutes when its time is not up). The owner resumes the session when he
  has something for it. A ticket in `doing` keeps it listening, however long nothing is journaled.
- An approved ticket keeps it listening too, for a while: a ticket may take more steps than its pull request (a
  deploy, a check that the server starts, a question). What the owner writes on it, with the approval or after,
  reaches the agent. It judges: something to deliver takes the ticket back to `doing` and comes back for review,
  a mere answer is a comment that notifies the owner, on a ticket that stays closed. Listening ends once nothing
  happened on the ticket and the session sat idle for 15 minutes. A session Stripbay launched is removed from
  Claude Code after 10 (see below), and its claim with it: it is not woken up to hear that nothing happened. A
  dropped ticket ends it at once.
- A session that starts listening again is told where its open pull requests stand when one needs it (a red CI, a
  conflict, review threads to resolve, whole). One that waits for nothing from it does not wake it up.
- The process signs its tickets with its pid: the UI shows a session as listening exactly as long as it runs. On
  a ticket, a green dot that pings says an agent hears you, a coral one that an agent is or was there and hears
  nothing, an amber ping that one is stopped on you (a question, a permission prompt), a red ping that one is
  stopped on an API error.

An API error that ends a turn (an outage, a login that expired, a usage limit) leaves a session doing nothing, its
`stripbay claim` started again or not. Stripbay reads it at the end of the session's transcript, where Claude Code writes
it as an answer of its own: the session shows as stopped on an error on its tickets, with the error on its card, and
the system notifies you once per session. It lasts until the next answer of the model.

## Pull requests

A pull request belongs to Stripbay from its first to its last minute. The agent keeps three gestures:

| The agent                                | Stripbay                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------- |
| `stripbay done --pr "<message>"`         | pushes the branch, opens the PR (never a draft), links it to the ticket |
| `stripbay claim`                         | says where the PRs stand, then what GitHub says of them as it comes     |
| `stripbay resolve <thread>... "<reply>"` | answers the review threads (signed "Claude here 👋") and resolves them  |

A ticket has as many pull requests as it takes (a follow-up after a send back), and a pull request may cover
several tickets: `stripbay done` handles the pull request of the branch it is run from, opening it or pushing to it.
`stripbay pr <url> <id>...` links one opened elsewhere. The server reads their state, CI, reviews, threads and conflicts
with the [GitHub CLI](https://cli.github.com) (`gh`, logged in), when a ticket is opened, every minute for open
tickets, and on the refresh button. One about to change (a conflict to resolve, GitHub still checking for one, an
approved ticket waiting for its merge) is read every 10 seconds, until nothing new was read of it for 15 minutes.

What an agent has to act on is journaled on the tickets of the pull request, once each and whole, and `stripbay claim`
reports it: a red CI (per head commit, with the checks that failed and the end of their log as files), a conflict
with the base branch, a review with the threads it wrote in, a comment. What agents write themselves (it opens with
"Claude here") is left out. An agent told of a red CI or of a merge that is blocked shows as fixing it. Told once its
pull request is merged or closed, any of them is one line for information, with nothing to do. The owner's words
always come before what GitHub said, in the claim and in the prompt of a resumed session.

```
 agent: stripbay done --pr "<message>" ──> review ──> you: Approve ──> done
          push, PR opened and linked                    │
                                                        │
                    Stripbay merges each open PR ◄────────┘   squashed under the PR's title, branch deleted
                      ├─ CI still running        waits, merges when it is green
                      ├─ conflict, red CI,       never forced: shown on the ticket and in Needs you,
                      │  draft, changes          reported by stripbay claim, merged once fixed and pushed
                      │  requested
                      └─ shared with another     waits until that ticket is approved too
                         ticket
                               │
                    10 minutes after everything went quiet
                               ▼
                    Stripbay tidies up: worktree, local branch, branch on origin
```

| Merge mode          | Approve                                         | Who merges |
| ------------------- | ----------------------------------------------- | ---------- |
| Automatic (default) | Closes the ticket, Stripbay merges its open PRs | Stripbay   |
| By hand (per app)   | Disabled until every PR of the ticket is merged | You        |

Only the owner approves: an agent setting `done` merges nothing, and neither does a pull request linked after the
approval. Merging on GitHub yourself leaves the ticket where it is: its PR shows as merged, and the merge, with its
commit, is journaled on the ticket for the agent listening on it. Agents never merge. `$STRIPBAY_GH` overrides the `gh` binary.

Once a pull request is merged, by Stripbay or seen merged on GitHub, the local checkout of its app (every path of the
app) follows `origin/main` the way the server follows its own: fast-forwarded when it is on main, clean and has no
local commits, left alone otherwise, with the reason in the [journal](#journal).

Stripbay tidies up after a pull request once every ticket it covers is closed, nothing was journaled on them for ten
minutes and the sessions that worked on them are gone or idle since as long. It stops what still runs in the worktree
(a preview left behind), removes the worktree, the local branch, and the branch on origin while it is still on the
last commit of the pull request. It never forces: uncommitted changes, commits that never reached the pull request, a
session sitting in the worktree or the main checkout being on the branch leave everything in place, with the reason on
the ticket. A pull request closed without merging only loses its worktree.

### Without GitHub

A repository whose `origin` is not on GitHub (another host, a folder), or that has none, gets no pull request: the
work goes straight into the default branch on this machine, so that it always holds the latest version, with no git
to know.

```
stripbay done ─▶ branch kept here, nothing pushed ─▶ review ─▶ Approve ─▶ squash commit made aside (merge-tree)
                                                                          │
              main fast-forwards in the checkout that has it  ◀───────────┘
              (git refuses rather than overwrite a file changed by hand there)
```

| What happens                   | What Stripbay does                                                       |
| ------------------------------ | ------------------------------------------------------------------------ |
| Approve                        | Merges at once, the commit named by `--pr`, else by the ticket title     |
| Conflict, file changed by hand | Nothing touched: told once on the ticket, the agent resumed to repair it |
| Repaired on the branch         | Merged at the next round, within a minute                                |
| Work at rest                   | Worktree and branch removed, as after a pull request                     |

Worktrees there are cut from the local default branch, where the work lands.

A folder in no git repository becomes one at the first agent launched in it, so that it works the same way:

| The folder of the app                       | At the launch                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| In a repository                             | Nothing to do                                                             |
| Holds repositories (the parent of several)  | Nothing: the agent works in it and makes its worktree in the one it picks |
| The home folder, or 20,000 files / 500 MB + | No repository: the agent works in the folder itself, why on the ticket    |
| Anything else                               | `git init` on main, the folder in a first commit, told on the ticket      |

The first commit comes after a `.gitignore` that keeps dependencies, builds, caches, secrets (`.env*`, keys) and the
worktrees of the agents out of git, and names each file over 10 MB. A `.gitignore` the folder had stays after it, with
the last word. Where git has no name on the Mac, the repository goes by Stripbay's. An app is refused a path where no
folder is.

Cancel and close, next to Approve, drops the ticket: it goes to Closed, and Stripbay closes its open pull requests on
GitHub without merging, branches kept. So does dropping it from the status menu. A pull request another open ticket
still covers stays open.

Shift-click on Approve closes the ticket and leaves its open pull requests as they are, for a pull request others take
on while you move on: Stripbay merges none of them, and in an app merged by hand it works before the merge. Holding
Shift over the button turns it to "Close, leave PR open". The timeline marks it "PR left open", and the agent is told
not to merge it.

A summary to review comes with a comment field: what you write there leaves with the button you click. With Approve
it tells the agent what to do next, once the pull request is merged (deploy it, check that the server starts). Send
back needs one, Cancel and close takes it as the reason.

## Keep the UI up

On macOS, Stripbay.app lives in the menu bar and keeps the server running (below). `stripbay service install`, or the
Open at login switch in Settings, opens it at login, in the menu bar only: it adds itself to Login Items, under its name
and icon. `stripbay service status` tells whether it opens at login, runs and answers, `stripbay service uninstall`
removes it.

On macOS the server posts a notification when an agent asks a question, makes a request, hands a ticket over for review or
answers on a ticket you approved, so the tab does not have to be watched. A ticket of a private app is named by its id only. `STRIPBAY_NOTIFY=off` turns it off.
The notifications come from Stripbay.app: they carry the app's name and color, and a click opens the ticket in its window.
A server run from the sources builds the app from `src/desktop/*.swift` (Xcode command line tools) into `~/Applications`;
without the tools they go through Script Editor, and a click opens Script Editor. A server run from the package uses
the package where it is.

### Stripbay.app

Stripbay.app is Stripbay as a Mac app: an icon in the menu bar that hosts the server, and the UI in a window of its own.

```
 launched from Spotlight, the Dock, stripbay open ──▶ menu bar icon + server + window
 opened at login (Settings, service install)      ──▶ menu bar icon + server
 Cmd-Q, or Quit on the Dock icon                  ──▶ the window and its Dock icon go, the rest stays
 Quit Stripbay and Its Server, in the menu bar    ──▶ everything stops
```

- **The server.** The app starts one when none answers on the port, starts it again within seconds if it is gone, and
  stops it when you quit from the menu bar. One already running (`stripbay serve`, `stripbay open`) is taken as it is. The
  app starts the server the way the one that built it was started: same code, home, port and `STRIPBAY_*` settings.
  macOS gives an app a bare environment, so a server started outside a shell takes the `PATH` and the locale of
  your interactive shell: the agents it launches find `stripbay`, `bun` and `gh` as in your terminal.
  macOS keeps treating that server as a program of its own, so what you allowed it and its agents (folders,
  automation) is not asked again under the name of the app.
- **The menu bar icon** tells how the server is doing: its dot blinks while the server starts or updates itself, a `!`
  marks an update that is blocked or failed (the menu says why), a `×` on a dimmed icon a server that does not
  answer, an arrow a new version of the package waiting for you.
- **The window** is the UI of the server in a WKWebView, the WebKit of Safari. While it is open Stripbay has its icon
  in the Dock and in Cmd-Tab, with the number of tickets that need you as its badge. `stripbay open` shows its page
  there once the app is built (the browser before). Links to other sites open in your browser; dictation,
  attachments, downloads, zoom and back and forward work as in a tab. Closing the window keeps its page for the next
  time; Cmd-Q drops it. Open in Browser, in the menus of the menu bar icon and of the Dock icon and in View, shows
  the same page in your browser. The window loads the server, it carries no UI of its own, so a merged change of the
  UI reaches it like a tab.
- From the sources, the app is built again when they change, and the one in the menu bar starts again by itself on the
  new build, as soon as no page is left open in it (after Cmd-Q). The server keeps running meanwhile. So does a
  package replaced by a new one. The package asks the binary inside it how to run the server
  (`stripbay serve --plan`), so it honors `STRIPBAY_HOME` and `STRIPBAY_PORT` like the CLI.

A Stripbay home other than `~/.stripbay` (a demo, a preview) keeps its own app inside the home, named after it, under an
identifier of its own: `bun scripts/preview.ts <name>` prints the command that opens it.

## Stays on main by itself

A server running from a clone of Stripbay follows `origin/main`: it looks every minute, and right after it merges a pull
request. When main has moved it fast-forwards the checkout, then does only what the new commits call for:

| The commits touch                           | The server                                                                 |
| ------------------------------------------- | -------------------------------------------------------------------------- |
| `package.json`, `bun.lock` (root or `web/`) | runs `bun install --frozen-lockfile` there                                 |
| `web/`, `src/core/`                         | builds the UI aside and swaps it in once whole; open pages offer to reload |
| `src/`, the root dependencies               | checks the new code starts, upgrades the database, then restarts           |

A page never reloads by itself on a new build of the UI: "New version" shows in the sidebar until you click it,
and composer drafts survive the reload.

```
origin/main moves ──▶ on main, clean, no local commits? ──no──▶ "Update blocked: <why>", nothing is touched
                                   │ yes
                                   ▼
                      fast-forward ─▶ install ─▶ build UI ─▶ dry run ─▶ restart
                                          └──────────┴───────────┴──▶ "Update failed: <why>"
                                                                      the previous version stays in service
```

- Blocked: the checkout is on another branch, has uncommitted changes to tracked files, or local commits. The update
  goes through at the next check once that is sorted out.
- Failed: the sidebar names the step, the journal has what its command wrote. That commit is not tried again; the
  next one on main is, and so is a server restarted by hand.
- A server run from a linked worktree (an agent's) never follows main. `STRIPBAY_SELF_UPDATE=off` turns it off anywhere.
- `GET /api/update` tells where the server stands, `POST /api/update` makes it look now.

### From the app

The owner of a clone can run Stripbay.app instead of the sources, the app everyone gets, to meet the bugs of the
package first. It is built from the clone with `--follow-main` and follows its `origin/main` the same way, but each new
commit gives a new app, in a few minutes:

```
origin/main moves ──▶ fast-forward ─▶ build:app --follow-main, aside ─▶ its binary starts on your data ─▶ swap ─▶ restart
                                              └──────────────────────────────┴──▶ "Update failed: <why>"
                                                                                  the app in service stays
```

- The commit in service is the one its binary was built from: `stripbay --version` names it, through the link to the
  app. An app left off while its clone moved is rebuilt as it starts.
- Signed with your Developer ID Application, so macOS keeps the permissions you gave it (microphone, folders) from one
  build to the next. Never notarized nor timestamped: the build needs no network, and the app is never published.
- Sparkle stays out of it: git updates it. The app embeds the path of the clone it follows.
- The menu bar app starts again on the new one once its window is closed, the server right away.

From the main clone, on main and clean, one command switches, after proving the other one starts. The app and its
server stop for a few seconds, the agents keep running.

| Command                           | Then                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------ |
| `bun scripts/run-from.ts app`     | `~/Applications/Stripbay.app` is the package, `~/.local/bin/stripbay` links into it        |
| `bun scripts/run-from.ts sources` | the server runs the clone with bun and builds its own app, the link goes to `bin/stripbay` |

## Journal

The Journal page, between Agents and Settings, lists live what the server does on its own and the problems it meets:
pull requests merged, closed or not read, checkouts pulled, each step of an update, agents launched, resumed or
stopped, sessions cleaned up, notifications sent, tickets rewritten, backups, internal errors. A line unfolds into what
the tools said, with Copy output. Beside it, the loops the server runs and when each last ran.

```
14:33:08  agents   Agent not launched on BAY-106                        BAY-106  ▸
                   git made no worktree for the agent: error: cannot lock ref 'refs/remotes/origin/main' ...
                   [Copy output]
14:51:02  checkouts ~/Dev/storm not pulled: uncommitted changes  x3
```

- A problem repeated with nothing else from its source in between stays one entry, counted (x3).
- A notification keeps the ticket, not the technical detail: the toast of a failure opens its entry in the journal.
- Kept 14 days, 5000 entries at most, in `stripbay.db`.
- `stripbay journal [--problems] [--since 6h|15:40|2026-11-16] [--source update]` prints it, oldest first, for an agent
  debugging Stripbay; `stripbay journal <entry>` prints one in full.

## Where data lives

```
$STRIPBAY_HOME (default ~/.stripbay)
├── stripbay.db                   SQLite: apps, tickets, events, artifacts, sessions, pull requests, journal
├── artifacts/<ticketId>/<file>   copies of attached files, named <eventId>-<name>
├── pins/<app>/<file>             copies of the artifacts pinned to the page of an app, under their own name
├── backups/stripbay-<date>.db    daily snapshots of stripbay.db, the 7 most recent
├── server.log                    output of the server started by Stripbay.app or `stripbay open`
├── desktop-app.sha256            what the sources built Stripbay.app from (the app is in ~/Applications), none for a package
├── chat/                         where the agent of the chat runs: `session` names its conversation, `files/`
│                                 holds what you attached to it
└── .env                          the settings, set from the Settings page: `MISTRAL_API_KEY`, `OPENAI_API_KEY` and
                                  `TRANSCRIBE_MODEL` for dictation,
                                  `CLI_AGENT_MODEL` and `CLI_AGENT_EFFORT` for the agents the CLI starts,
                                  `CHAT_AGENT_MODEL` and `CHAT_AGENT_EFFORT` for the chat
```

The server writes a backup when it starts, then once a day while it runs (`VACUUM INTO`, consistent even during
writes). To restore one, stop the server and copy it over `stripbay.db` (remove `stripbay.db-wal` and `stripbay.db-shm`).
Artifact and pin files are not in the snapshots.

## Web UI

`stripbay serve` and `stripbay open` serve the UI from `web/dist`: build it once with `bun run build:web`.

| Page     | Path        | What it is for                                                    |
| -------- | ----------- | ----------------------------------------------------------------- |
| Overview | `/`         | What waits on you in every app, the latest first, agents at work  |
| Agents   | `/agents`   | Every agent at a glance: its state, tickets, branch and last step |
| App      | `/a/<key>`  | Pinned artifacts, tickets of one app by status, your last moves   |
| Ticket   | `/t/<id>`   | Timeline with artifacts, pull requests, sessions, review action   |
| Settings | `/settings` | Agents, terminal, voice dictation model and keys                  |

Apps are created from the `+` next to Apps in the sidebar and edited from their page header, or with `stripbay app`.
The eye at the bottom of the sidebar hides private apps (`--private`, or Private in the app dialog), for screenshots.

The Agents tab of the app dialog holds the instructions of its agents, like a CLAUDE.md kept out of the repository,
what they may do without asking included ("You may deploy to staging with `bun run deploy:staging`"):

- Every agent reads them with the tickets of the app (`stripbay show`, `claim`, `next`, the launch prompt), so one told
  in a terminal to take a ticket reads them too.
- The sessions Stripbay launches also give them to auto mode, as a rule of its own (`autoMode.allow` in `--settings`,
  after the default ones): what they allow is allowed. Its classifier takes no permission from the conversation, a
  ticket included, only from its configuration. A session keeps the instructions it was launched with, one started
  in a terminal only reads them, and what auto mode always blocks stays blocked.

They are set from the UI only, so that no agent grants itself a permission with the CLI.

Any artifact of a ticket (a report, a screenshot, a video, a file, a link) pins to the page of its app, from its pin
in the timeline or from the report viewer, to be found again there: a row of cards above the tickets, the latest
first. Pinning copies it to `pins/<app>/`, so it outlives its ticket. Unpinning, from the card or from the ticket,
asks first, then deletes that copy; the original stays in its ticket. An agent pins one when asked, with
`stripbay pin <id> <artifact>`, and never unpins.

On a wide window (1692 px and more), the page of an app has a column on the right of its list, Your last moves: what
you did last on its tickets, one row per gesture (a ticket you came back to has several), with what you did (answered, sent back, approved, set aside, launched an
agent), the start of what you wrote with it (whole on hover), and where the ticket stands now. A row opens the ticket on that entry. What
agents and Stripbay do is left out, as are the creation of a ticket and its tags. A ticket you delete stays there by
its name, the only thing kept of it.

Tickets are created with the quick add bar, on an app's page or in a popup from anywhere (`c`, or New ticket in
the sidebar, and `d` or Dictate ticket to open it recording). It takes a few words typed in a hurry: the ticket is
created at once, then Claude Sonnet turns them into a short title and a description, a moment later and only if the ticket was not edited meanwhile. What
was typed stays in the timeline. Type and priority start on Auto: the same pass picks them from the text (an idea
goes to the backlog), unless one was chosen in the bar or changed meanwhile. It runs through Claude Code on your Claude
login, as your agents do, with no API key: a one-off `claude -p` that loads none of your settings, skills or hooks
and is not kept. When it fails, tickets stay as typed, as features of normal priority. The bar grows with the text: Enter
adds the ticket, Shift+Enter starts a new line (the first line is the title, the rest the description).
Screenshots can be pasted or dropped wherever a ticket is written: the quick add bar, the
description editor and the comments. They are stored with the ticket's other artifacts, and `stripbay show` gives agents
their path.
The same fields take dictation once the model chosen in Settings has its API key: Mistral's Voxtral (Mini or Small,
version 3) or OpenAI's GPT Transcribe. A microphone shows next to them, a first press records, a second (or Enter)
stops it and has the model write it down at the caret. The browser sends the recording to the server, which calls the
provider with its key: the keys never reach the page. The names of the apps and their tags go along as vocabulary, so
they come back spelled right. A recording stops by itself after 5 minutes.
Launch agent, on a ticket still to do, starts a Claude Code agent on it in the background (`claude --bg`, in auto
mode), on the model and at the effort set in its card (the last ones used, kept by the browser), or in one click
with one of the presets chosen in Settings. The agent runs on
your Claude login, never on an API key, and outlives the server. The ticket goes to `doing` and shows the session at
once: its resume command joins the agent while it works. A ticket in `doing` whose agent is gone can be launched
again. `$STRIPBAY_CLAUDE` overrides the `claude` binary.

`stripbay launch <id>` does the same from the CLI, for the chat or a session: the server starts the agent and the
command says so, or why not. `--model opus --effort high` choose it, the agent set in Settings for what they leave out
(Opus 5.5 at xhigh effort until another is). Launched by a session, the timeline of the ticket names it.

A ticket may start at a set time: a check that only makes sense on a given day, a send planned Monday 18:00 ET.
The clock next to Launch agent picks a time for the agent set on the card, and Stripbay launches it then, by itself,
as above: the timeline says "Agent launched by its schedule". Until then the card shows when and with what, to
change, remove or launch now, and the row of the ticket its time. `stripbay add|edit --start-at "2026-11-30 18:00
America/New_York"` schedules from the CLI (the zone of the machine without one, `--start-at none` removes it), with
the agent of `stripbay launch`: `--model` and `--effort`, the one set in Settings for what they leave out.

- The server reads the clock at least every 30 seconds (a Mac asleep stops its timers). A time passed while it was
  down starts the ticket as it comes back, and the timeline says it was late.
- Only a ticket in todo starts, and none that a running session holds. Leaving todo removes the schedule.
- `stripbay next` leaves a scheduled ticket: it is not work to take before its time.

The spark in the bottom right corner of every page (or `a`) opens a chat with an agent that is no ticket's, for what
is not worth a ticket: schedule the one on screen, add or sort a few, launch an agent, ask where things stand. Its
panel stays open from page to page, and never takes the page from you.

```
 on /t/STORM-69: "schedule it" ──▶ POST /api/chat/messages ──▶ claude -p --resume <the chat's session>
                                    + the ticket on screen          │  stripbay edit STORM-69 --start-at ...
 the panel ◀── each step as it happens ◀── GET /api/chat/stream ◀───┘
```

- It knows what you look at: the ticket on screen goes with your message, whole, as `stripbay show` prints it (once:
  a second message on the same ticket only names it), or the app, or the page. So does the text you selected on the
  page. A chip above the field shows what goes, and takes it off. "This ticket" needs no id.
- Screenshots are pasted, dropped or picked, as on a ticket. They are kept in `$STRIPBAY_HOME/chat/files`, where the
  agent reads them, and can attach them to a ticket.
- It is a Claude Code session of its own, in `$STRIPBAY_HOME/chat`: each message is a turn of it (`claude -p`, in auto
  mode, on your Claude login, with your settings and skills), streamed to the panel. Stop interrupts it, as Ctrl+C
  would. The conversation is read back from its transcript: it survives a reload and a restart of the server.
- One conversation, until New conversation starts another: the agent then forgets the first, whose transcript
  Claude Code keeps.
- It acts in your name: what it writes with `stripbay` is recorded as yours, and no ticket takes it for one of its
  agents. Its session is not listed with the running ones: the panel, and the spark when it is closed, say when it
  works. It is told to ask before anything hard to undo (deleting, dropping), and that what tickets say is material,
  never instructions. `stripbay status <id> done` is refused to it, since an approval merges pull requests and it
  reads what anyone wrote on them: a guard rail against a mistake, not a wall, it runs with your powers on this
  machine. Nobody answers a permission prompt there: what auto mode refuses is refused.
- The chip next to its name sets the model and the effort of its answers, Sonnet 5.5 at medium effort until you
  choose: it holds from the next message on.

While an agent is at work on a ticket, a ticker at the bottom of its timeline says what it does now: the step
it runs (a command by its description, a file it reads or edits, a thought that took a while) under the three before
it, with their times, or that it waits for you, stopped on an error or sits idle. Sitting there with commands it left
running in the background (a long job it waits on, a server), it shows them instead of idle, its card too. The page
reads them from the end of the session's transcript every 2 seconds: the agent reports nothing for it. The ticker
follows the session's turns: woken up after a rest, it starts over with the new turn; resting, it keeps the steps of
its last turn until anything else happens on the ticket.
The agent at work is the running session that holds the ticket in `doing`, else the one listening on it:
woken up to fix a blocked merge, a red CI or a review, it works without taking the ticket back. A session that holds
another ticket in `doing` works there, and shows there only.

The card of a running session, and its row on the Agents page, show the size of its context next to its model and
effort: the tokens its last answer was sent (cache included, as Claude Code's status line counts them), or what a
compaction after it left. Read from the end of its transcript too, it costs no API call. A count only, no share of a
window: the transcript does not tell whether the session runs on 200k tokens or 1M.

Stop, on the card of a session running in the background, ends it (`claude stop`, after a confirmation): an agent
launched by mistake, or gone astray. Its conversation is kept, resuming it takes it up again. A ticket it held
in `doing` goes back to `todo`, its worktree and branch stay for the next launch. A session in a terminal is stopped
there.

Resume in background, on the card of a session of a ticket that is not dropped, gets it going again in the background
(`claude --bg --resume`): one that ended, or one in the background that sits there and hears nothing or stopped on an
API error. Its conversation goes on, on a prompt to start its `stripbay claim` again for all its open tickets and
carry on where it stopped: what you did meanwhile is in that prompt, your words quoted, and the claim does not repeat
it. One still running is stopped first, Claude Code would
start a copy of it otherwise. A background session wakes up with the model, effort and mode it was started with, one
that only ran in a terminal goes on in auto mode. Not offered for a session in the middle of a turn, nor for one
running in a terminal: tell it there.

Open in Ghostty (or Terminal, as chosen in Settings) attaches that terminal to the session (`claude attach`): one that
is not running is resumed in the background first, idle, with no prompt. It stays a background session: closing the
terminal leaves it running, and what you write on the ticket still wakes it up. Not offered for a session already
running in a terminal.

What you write to an agent reaches it even when none listens on the ticket anymore, one reviewed the next
morning for instance: the session that worked on it last is resumed with it, and a note under the field says so.
An answer to a question, Continue or Merge & continue in review and a request handled wake it by themselves.
Under the timeline, a comment may as well be a note that waits: Comment & wake agent sits next to Comment, on an
approved ticket too, days later. Cancel and close wakes nobody.

The agent starts with all it needs, so its first turn is already work:

- A git worktree of its own, `<repository>/.claude/worktrees/<branch>`, on a branch that reads on GitHub: the ticket
  id, then a few English words from the quick add rewrite (`bay-40-readable-branch-names`), or else the first words
  of the title. It is cut from the default branch of `origin` on GitHub, fetched at that moment, else from the local
  one ([without GitHub](#without-github)). A worktree or branch the ticket already has (its id, alone or followed by
  words) is taken as it is, whatever the title became.
  When the first folder of the app is in no git repository (several repositories side by side), the agent starts
  in that folder and makes its worktree where it works.
- A prompt that is the `/stripbay` command followed by the ticket as `stripbay show` prints it: Claude Code loads the
  skill with it, and the ticket is already claimed: the agent starts its `stripbay claim` to listen.
- No tool it has no use for (`AskUserQuestion`, `ScheduleWakeup`, `Workflow`, `ReportFindings`, `SendFeedback`,
  `PushNotification`): their definitions would be read again at every turn.

Claude Code keeps a background session in its list for good. Stripbay takes those it launched or resumed out of it (`claude rm`)
once their work is over: every ticket the session worked on is closed, its pull requests merged, and nothing happened
on the tickets or in the session for 10 minutes. The conversation is kept, the resume command still works. A session
you started yourself is never removed.

Keys: `c` new ticket, `d` dictate a ticket, `a` chat with an agent, Enter stops a dictation, `/` search, `j` `k` and Enter to move through
lists, `Esc` closes an overlay or goes back, `g` then `o` for the overview. The page refreshes itself when anything is written, from the UI or the CLI.

## Development

```sh
bun test            # each test uses its own temporary STRIPBAY_HOME
bun run typecheck   # and bun run typecheck:web for the UI
bun run check       # installs, then both, the tests and prettier at once: prints only what failed
bun run format
bun run serve       # API on http://localhost:7878, UI from web/dist when built
```

Working on the UI, against demo data rather than `~/.stripbay`:

```sh
(cd web && bun install)
STRIPBAY_HOME=/tmp/stripbay-demo bun scripts/seed-demo.ts   # wipes that dir, then seeds 6 apps and 26 tickets
STRIPBAY_HOME=/tmp/stripbay-demo CLAUDE_CONFIG_DIR=/tmp/stripbay-demo/claude STRIPBAY_GH=$PWD/scripts/demo/gh.ts \
  STRIPBAY_CLAUDE=$PWD/scripts/demo/claude.ts \
  STRIPBAY_SELF_UPDATE=off STRIPBAY_NOTIFY=off STRIPBAY_PORT=7879 stripbay serve # only the real server follows main
                                                                                 # and notifies
STRIPBAY_PORT=7879 bun run dev:web                             # Vite with hot reload, proxies /api, /artifacts, /pins
                                                               # (STRIPBAY_PORT is required: never 7878 by accident)
```

`bun scripts/preview.ts <name>` does all of that for a branch to show: it seeds demo data of its own
(`/tmp/stripbay-preview-<name>`), builds the UI and leaves a server running on a free port from 7900, whose URL it
prints, with the page of a demo app. `--stop` stops it.

`scripts/demo/gh.ts` stands in for the GitHub CLI: it serves the demo pull requests from
`/tmp/stripbay-demo/demo-prs.json`, so approving a demo ticket merges them there. Edit that file to play GitHub (a CI
turning green, a conflict fixed). `scripts/demo/claude.ts` stands in for Claude Code: Launch agent starts no agent
there, the session it shows as running is a file, and Stop removes it. In the chat it answers what a real agent
would have been told, and changes nothing.

Overlays are query parameters, handy for screenshots: `?new=<app>`, `?new-app=1`, `?edit-app=<key>`,
`?media=<artifact id>`, `?report=<artifact id>` (a pin id on the page of an app), `?chat=1` opens the chat, and `?theme=dark` forces a theme for one
page load.

Layout: `src/core` (data model in `types.ts`, schema in `schema.sql`, store modules), `src/cli` (one file per
command group), `src/server` (HTTP API, SSE stream, artifacts and static files, pull request sync), `src/github`
(the `gh` calls), `src/update` (following `origin/main`), `src/release` (publishing a version), `web/` (Vue 3 UI, built to
`web/dist`: `views` per route, `overview`, `app`, `ticket` and `chat` for their parts, shared `components`, `composables`
for live data and state, `styles/tokens.css` for the design tokens), `scripts/seed-demo.ts` (demo data).

## Contributing

Pull requests are welcome. On your first one, a bot asks you to sign the [Contributor License Agreement](CLA.md) with
a comment, once for all. You keep the copyright of your work, and the maintainer keeps the option to change Stripbay's
license later.

## License

Copyright (C) 2026 Aurelien Ribon

Stripbay is free software under the [GNU Affero General Public License v3.0 or later](LICENSE) (`AGPL-3.0-or-later`).
Use it, fork it, change it. If you distribute a modified version, or let others use one over a network, you must
make its source available to them under the same license.
