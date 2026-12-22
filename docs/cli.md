# Commands

Agents work with Stripbay through the `stripbay` command, and so can you. It works without the server: both use the
same core library on SQLite, and writes are safe across concurrent processes.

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
| `stripbay clip <url> <out.mp4> [--selector <s>] [--schemes both]`  | Film a page into an MP4 clip, list its pops             |
| `stripbay service install\|uninstall\|status`                      | Open Stripbay.app at login, in the menu bar (opt-in)    |
| `stripbay doctor [--json]`                                         | Check what Stripbay needs, each problem with its fix    |

`stripbay clip` freezes the animations of the page (CSS animations and transitions, Web Animations) and plays them
frame by frame, so the clip is smooth whatever the capture speed. An animation played to its end finishes as it would
live: what the page chains on it (a navigation, the next motion) plays too, from the frame it shows up in.
`--before <js>` reaches the state to film, `--schemes both` puts light and dark side by side.

The extension of the file names its format. An `.mp4` is the one to attach to a ticket: H.264 encoded by ffmpeg
(`brew install ffmpeg`, or `$STRIPBAY_FFMPEG`), a tenth of the bytes of the GIF on a page that scrolls, and the UI
plays it in a loop as it would a GIF ([web-ui.md](web-ui.md)). A `.gif` is for where only an image shows,
as in a README or a pull request on GitHub: it is encoded in JavaScript, no ffmpeg needed, and after the first frame,
each one only covers the box around what changed.

Then it lists the pops, the jumps an eye misses in a clip that plays: a part of the area that changes at once, in one
to three frames, calm the frames before and after. Each with the frame that shows it (counted from 0), its time,
where it sits and the frames to look at:

```
Saved /tmp/list.mp4 (1200x800, 72 frames, 38 KB)
Pop at frame 32 (0.53 s), center, 30% of the area: look at frames 31-33.
```

It measures the first scheme at 60 fps, a frame per refresh of a screen, whatever `--fps`: slower, the first frame of
a fast transition (140 ms in ease-out) holds most of its motion, and passes for a pop. An `.mp4` is filmed at 60 fps
too by default, and a `.gif` at 30, a frame every two refreshes: its delays are in hundredths of a second, and
browsers slow any of 1 or less to 10, hence 50 fps at most. A `--fps` that divides 60 (30, 20, 15) plays evenly on a
screen, and shares its frames with the measure. A pop is a frame to look at, not a verdict (a
focus ring shows at once on purpose), and motion that stops dead is no pop. It needs calm frames around: a jump in the
middle of a page-wide fade goes unseen. A change made by `--before` is in frame 0 already, where nothing shows a pop:
make it later in the time of the clip, `document.body.animate([], 300).finished.then(() => button.click())` clicks at
300 ms.

`stripbay shot` and `stripbay clip` use `$STRIPBAY_BROWSER` when set, else the newest Playwright `chrome-headless-shell`
(`bunx playwright install chromium-headless-shell`), else Chrome, Chromium, Brave or Edge from `/Applications`. Full
browser builds can hang in headless mode on some macOS versions: the headless shell is the reliable choice, and a run
that hangs is killed after 20 seconds.

The server answers on port 7878. When another program listens on 7878 as it starts, on any address, the server takes
the first free port from 7880 for that run and writes it in the `port` file of the home: `stripbay`, Stripbay.app and
the links they print find the server there. It is back on 7878 at the first start that finds it free. Nothing is lost
with the port: the theme and the other choices of the pages are settings of the server (`.env`), not of the browser.
Settings names the program that has 7878. A port asked for (`--port`, `$STRIPBAY_PORT`) is that one or none: the
server refuses to start while another program listens on it. Once started, the server holds its port on 127.0.0.1 and
on [::1], where `localhost` goes first: a program started after it cannot answer `http://localhost:7878` in its place.

```
 no port asked ──▶ its server runs  ──▶ the port it is on
                   └─ else          ──▶ first of 7878, 7880…7899 no other program has, written in `port` off 7878
 port asked    ──▶ that one, or an error naming the program that has it
```

A ticket belongs to the session that claimed it, while it is in `doing` and that session runs, or while that
session listens on it (below). Other sessions can comment on the ticket, but `claim`, `log`, `blocked`, `request`, `done`,
`status` and `pr` are refused (`stripbay claim --force` takes the ticket over, for when the user asks for it). The user is never refused. A value starting with `-` goes last, after the options and `--`:
`stripbay add luck -t chore -- "-50% load time"`. `--body -` reads the body from stdin.

Read commands accept `--json`. Writes are authored by `agent` when `CLAUDE_CODE_SESSION_ID` is set (Claude Code
sets it), by `user` otherwise, and in the session of the chat of the web UI, which acts for the owner. Agent writes also record the session, its cwd and git branch on the ticket.

For an agent, `stripbay claim <id>...` does not return: it takes the tickets, prints those new to its session, then
listens. It checks the database every 2 seconds and prints one line per action of the owner (he comments, sends back,
answers, approves or drops one of the tickets), and what the server journaled of their [pull requests](pull-requests.md),
so an agent needs no watch of its own on GitHub or GitLab. An agent runs it under Claude Code's Monitor tool, from its first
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
  Claude Code after 10 (see [Web UI](web-ui.md)), and its claim with it: it is not woken up to hear that nothing happened. A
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
