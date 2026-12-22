# Stripbay.app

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
  your interactive shell: the agents it launches find `stripbay`, `bun`, `gh` and `glab` as in your terminal.
  macOS keeps treating that server as a program of its own, so what you allowed it and its agents (folders,
  automation) is not asked again under the name of the app.
- **The menu bar icon** tells how the server is doing: its dot blinks while the server starts or updates itself, a `!`
  marks an update that is blocked or failed (the menu says why), a `×` on a dimmed icon a server that does not
  answer, an arrow a new version of the package waiting for you.
- **The window** is the UI of the server in a WKWebView, the WebKit of Safari. While it is open Stripbay has its icon
  in the Dock and in Cmd-Tab, with the number of tickets that need you as its badge. `stripbay open` shows its page
  there once the app is built (the browser before). A page opened there (a click on a notification, `stripbay open`)
  comes as a link of the page shown would: no reload, a ticket comes in with its motion, and Back or Escape returns
  where you were. Links to other sites open in your browser; dictation,
  attachments, downloads and zoom work as in a tab. A horizontal swipe scrolls the page and never goes back or forward:
  the pages have their own buttons for that, and View its Back and Forward (Cmd-[, Cmd-]). Closing the window keeps
  its page for the next time; Cmd-Q drops it. Open in Browser, in the menus of the menu bar icon and of the Dock icon and in View, shows
  the same page in your browser. The window loads the server, it carries no UI of its own, so a merged change of the
  UI reaches it like a tab. With Option held, Actual Size in View becomes As on a 2560 px Screen (Option-Cmd-0): the
  pages are laid out as a 2560 px wide screen shows them, zoomed out to fit the window, to look at wide layouts from
  a laptop. The same again, or Actual Size, comes back.
- From the sources, the app is built again when they change, and the one in the menu bar starts again by itself on the
  new build, as soon as no page is left open in it (after Cmd-Q). The server keeps running meanwhile. So does a
  package replaced by a new one. The package asks the binary inside it how to run the server
  (`stripbay serve --plan`), so it honors `STRIPBAY_HOME` and `STRIPBAY_PORT` like the CLI, and like it leaves a 7878
  that another program has for a [free port](cli.md).

A Stripbay home other than `~/.stripbay` (a demo, a preview) keeps its own app inside the home, named after it, under an
identifier of its own: `bun scripts/preview.ts <name>` prints the command that opens it.

A server has one app in the menu bar. Another copy launched for the same port (a build of the app that macOS picks for a
click on a notification, a second copy found by Spotlight) hands what it was opened for to the app in place, which shows
it, and quits at once. Building the app leaves it unknown to macOS until it is installed, so a build in progress is
never the one a click opens.

## At login, and notifications

On macOS, Stripbay.app lives in the menu bar and keeps the server running (above). `stripbay service install`, or the
Open at login switch in Settings, opens it at login, in the menu bar only: it adds itself to Login Items, under its name
and icon. `stripbay service status` tells whether it opens at login, runs and answers, `stripbay service uninstall`
removes it.

On macOS the server posts a notification when an agent asks a question, makes a request, hands a ticket over for review or
answers on a ticket you approved, so the tab does not have to be watched. A ticket of a private app is named by its id only. `STRIPBAY_NOTIFY=off` turns it off.
The notifications come from Stripbay.app: they carry the app's name and color, and a click opens the ticket in its window.
A server run from the sources builds the app from `src/desktop/*.swift` (Xcode command line tools) into `~/Applications`;
without the tools they go through Script Editor, and a click opens Script Editor. A server run from the package uses
the package where it is.

## Building it

Stripbay.app runs on macOS 13.3 and later, on Apple Silicon.

`bun run build:app` writes `build/Stripbay.app`, the app people download: the menu bar host in `Contents/MacOS`, the
binary of Stripbay in `Contents/Helpers` (CLI, server, UI, skill). Copied alone into `/Applications`, it needs neither
Bun nor Xcode. Its server installs the skill and links `~/.local/bin/stripbay` to its binary each time it starts, and
the window opens on the UI, whose Settings page lists what else the machine needs (git, Claude Code) or may use (gh, glab).

| Command                                         | Signed with                                       | For                                                                     |
| ----------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------- |
| `bun run build:app --adhoc`                     | nothing (ad hoc), no certificate needed           | tests, previews                                                         |
| `bun run build:app`                             | the Developer ID Application of your keychain     | your own Mac                                                            |
| `bun run build:app --notarize <profile>`        | the same, then notarized by Apple and stapled     | everyone else                                                           |
| `bun run build:app --follow-main`               | your Developer ID, no timestamp nor Sparkle       | your own Stripbay, [rebuilt at each merge](self-update.md#from-the-app) |
| `bun run build:app --adhoc --updates-key <key>` | nothing (ad hoc), updates signed with another key | the [dry run of a release](releasing.md)                                |

`<profile>` is a keychain profile of `xcrun notarytool store-credentials`. The app, its binary and Sparkle run under
the hardened runtime, the binary with the JIT rights Bun needs.

## Updates

The app updates itself with [Sparkle](https://sparkle-project.org), from the GitHub Releases of Stripbay
(`src/desktop/product.ts` names the feed and its public key). The build downloads Sparkle at the version
`src/desktop/sparkle.ts` pins, checks its checksum and keeps it in `~/Library/Caches/Stripbay`; `--no-updates` leaves
it out, for an app something else keeps up to date.

```
the server reads the feed, every hour ─▶ "Stripbay 0.2.0 · Install" in the sidebar ─▶ click
   ─▶ Sparkle's window: what is new + Install Update ─▶ downloads the delta when it can ─▶ checks its EdDSA signature
   ─▶ the app stops its server and quits ─▶ Sparkle replaces the app and opens it
   ─▶ its server starts on the new binary, the command follows its link
```

- Nothing installs without a click, and no window of Sparkle shows by itself. The server of the app reads the feed as
  it starts and every hour: a newer version that runs on this macOS shows at the bottom of the sidebar until the app
  restarts on it. In the window, a click brings Sparkle's window. A browser cannot reach Sparkle: its notice links
  to what is new and points to the menu bar.
- Found by Sparkle's own daily check, the version also waits in the menu bar ("Install Stripbay 0.2.0…") and in a
  notification.
- Check for Updates… in the menu of the menu bar icon looks now.
- `STRIPBAY_FEED`, a URL or a file, makes any server watch that feed instead: a demo shows the notice with a feed of its
  own.
- The new version is in place before anyone knows whether its server starts: one that does not start says so, with
  the releases page, where the previous version stays. The database has a backup a day in `~/.stripbay/backups`.
