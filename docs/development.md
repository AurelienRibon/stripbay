# Development

## From the sources

Requires [Bun](https://bun.sh) 1.3.

```sh
bun install
ln -sf "$PWD/bin/stripbay" ~/.local/bin/stripbay   # any directory in PATH
stripbay app add storm --name STORM --prefix STORM --path ~/Dev/storm
```

`stripbay serve` then runs the server and the UI, once the UI is built (`bun run build:web`).

## Tests and demo data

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
STRIPBAY_HOME=/tmp/stripbay-demo bun scripts/seed-demo.ts   # wipes that dir, then seeds 6 apps and 40 tickets
STRIPBAY_HOME=/tmp/stripbay-demo CLAUDE_CONFIG_DIR=/tmp/stripbay-demo/claude STRIPBAY_GH=$PWD/scripts/demo/gh.ts \
  STRIPBAY_CLAUDE=$PWD/scripts/demo/claude.ts \
  STRIPBAY_SELF_UPDATE=off STRIPBAY_NOTIFY=off STRIPBAY_PORT=7879 stripbay serve # only the real server follows main
                                                                                 # and notifies
STRIPBAY_PORT=7879 bun run dev:web                             # Vite with hot reload, proxies /api, /artifacts, /pins
                                                               # (STRIPBAY_PORT is required: never 7878 by accident)
```

`bun scripts/preview.ts <name>` does all of that for a branch to show: it seeds demo data of its own
(`/tmp/stripbay-preview-<name>`), builds the UI and leaves a server running on a free port from 7900, whose URL it
prints, with the page of a demo app. `--stop` stops it, as a new start does first: only the servers of its own home,
never another preview that took its port since.

`scripts/demo/gh.ts` stands in for the GitHub CLI: it serves the demo pull requests from
`/tmp/stripbay-demo/demo-prs.json`, so approving a demo ticket merges them there. Edit that file to play GitHub (a CI
turning green, a conflict fixed). `scripts/demo/claude.ts` stands in for Claude Code: Launch agent starts no agent
there, the session it shows as running is a file, and Stop removes it. A new app is not trusted there either: its card
opens the stand-in, which asks and keeps the answer in the demo. A new ticket shows being rewritten for the
time a model takes, and stays as typed, but for one a film types: it gets the rewrite a model would give
(`scripts/demo/rewrites.ts`). In the chat it answers what a real agent would have been told, and changes
nothing.

Overlays are query parameters, handy for screenshots: `?new=<app>`, `?new-app=1`, `?edit-app=<key>`,
`?media=<artifact id>`, `?report=<artifact id>` (a pin id on the page of an app), `?chat=1` opens the chat, and `?theme=dark` forces a theme for one
page load.

## The images of the README

`bun scripts/readme-media.ts` captures the images of `README.md` and of the site, and the films of the site, into
`docs/images/`, from a demo of its own that it starts and stops (`bun scripts/readme-media.ts life answer rewrite hero`
for the films only). Each image or film is a short function of `scripts/readme-media.ts`: the page to open, the frame
to keep, and for a film the gestures to play. It needs the browser `stripbay shot` uses, and `ffmpeg` for the films.
Run it again when the interface changed, and look at each file before committing it.

Stills are taken at twice the size, with a thin border and rounded corners to stand out on the page of GitHub, light
or dark. Films are played with a real pointer and keyboard, at twice the size and 60 frames a second
(`scripts/film/camera.ts`): an MP4 that loops on the site, and its poster, the PNG of its first frame. They are
rendered frame by frame: the page keeps its time on a clock of its own (`scripts/film/clock.ts`), which stops as the
film starts, then moves on one frame at a time, each frame captured once the page is at its time. Every frame is on
time, however slow the capture. The films of the life of a ticket, of its rewrite and of the hero play the model, the
agent and GitHub on the demo (`scripts/film/stage.ts`), and hold the rewrite and the launch of the ticket they type
until the film shows them (`scripts/demo/holds.ts`).

The hero film moves the tickets of its app as their agents and their owner would, and brings each one back as it found
it (`scripts/film/cast.ts`): it loops.

## The films of the launch

`bun scripts/launch-films.ts [main | dictate | focus | agents] [--draft] [--out <dir>]` shoots the films of the posts,
silent, with captions, at 1920 x 1080 and 60 frames a second. They go to `/tmp/stripbay-launch` unless told, never into
the repository. Each has a demo of its own. A minute of film takes about 10 minutes, a `--draft` about 3: smaller, at
half the pace. `--built` keeps the UI as last built, for several films at once.

```
 desk (scripts/film/desk/page.html)                      moved by
 ├── world ── the window of Stripbay: the app in a frame   the camera: zoomOn, zoomOut
 │         └─ the pointer, and what a film adds            the gestures of readme/studio.ts
 ├── space ── the two ends of `main`, over all of it         launch/main-space.ts
 └── captions, over the picture                            caption, speak, signOff
```

- The app is laid out once and never knows that it is zoomed on. Its text is drawn again at each zoom, so it stays sharp.
- The frame and the desk keep their time on the same clock (`scripts/film/clock.ts`), one frame at a time.
- A film dictates with a microphone of the desk: the app records and writes down what the captions say. No recording
  leaves the page.
- `scripts/film/launch/` holds a file per film: what it tells, then its scene.

`main` opens and ends in three dimensions, with three.js (`scripts/film/space/`, called by `launch/main-space.ts`): its
canvas lies over the desk, and comes and goes while the screen of its laptop fills the picture, on the very pixels of
the app.

- It has two scenes: `storm/`, the opening, and `calm/`, the desk in the morning sun the film ends on.
- All of it is a function of the time (`curves.ts`). In the storm, `beats.ts` says when, `camera.ts` from where,
  `flock.ts` where each session is.
- Each frame is drawn 96 times while the shutter is open, from as many points of the lens, and added up (`lens.ts`):
  that is the blur of what moves and of what is out of focus. It takes the graphics card of the Mac.
- The tickets of the storm are the open ones of the demo, and each goes to its place in the app, found on the page.

## Layout

`src/core` (data model in `types.ts`, schema in `schema.sql`, store modules), `src/cli` (one file per
command group), `src/server` (HTTP API, SSE stream, artifacts and static files, pull request sync), `src/github`
(the `gh` calls), `src/update` (following `origin/main`), `src/release` (publishing a version), `web/` (Vue 3 UI, built to
`web/dist`: `views` per route, `overview`, `app`, `ticket` and `chat` for their parts, shared `components`, `composables`
for live data and state, `styles/tokens.css` for the design tokens), `scripts/seed-demo.ts` (demo data).
