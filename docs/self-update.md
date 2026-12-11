# A clone that stays on main by itself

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

## From the app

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
- The menu bar app starts again on the new one once its window is quit (Cmd-Q), the server right away. Until then the
  app it replaced stays in `~/Applications/.stripbay-update`, and goes at the next update: macOS refuses the
  microphone to an app whose files are gone, and dictation would record silence.

From the main clone, on main and clean, one command switches, after proving the other one starts. The app and its
server stop for a few seconds, the agents keep running.

| Command                           | Then                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------ |
| `bun scripts/run-from.ts app`     | `~/Applications/Stripbay.app` is the package, `~/.local/bin/stripbay` links into it        |
| `bun scripts/run-from.ts sources` | the server runs the clone with bun and builds its own app, the link goes to `bin/stripbay` |
