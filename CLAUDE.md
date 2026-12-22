# Stripbay

Local ticket manager: Bun + TypeScript + `bun:sqlite` in `src/` (core, CLI, server), Vue 3 + Vite in `web/`,
agent skill in `skill/SKILL.md` (symlinked from `~/.claude/skills/stripbay`). `README.md` says what it is for,
`docs/` how it works.

## Never develop on the real data

The owner's tickets live in `~/.stripbay` and his server runs on port 7878, from the main checkout.

- Develop and test with `STRIPBAY_HOME=/tmp/stripbay-demo STRIPBAY_PORT=7879` (seed: `bun scripts/seed-demo.ts`).
- Serve the demo with `STRIPBAY_GH=$PWD/scripts/demo/gh.ts` and `STRIPBAY_GLAB=$PWD/scripts/demo/glab.ts`: the server
  merges pull requests for real with `gh` and `glab`, these stand-ins keep it away from GitHub and GitLab.
- Serve it with `STRIPBAY_CLAUDE=$PWD/scripts/demo/claude.ts` too: the server launches agents for real with
  `claude`, and a real agent would work with the owner's `stripbay`. This stand-in starts none.
- In a worktree, run the CLI as `bun src/cli/main.ts ...`: the `stripbay` in PATH runs the main checkout's code.
- `stripbay done` pushes the branch of the folder it is run from and opens its pull request, `stripbay resolve` writes
  on GitHub or GitLab: on demo data, run them with both set as above, and `done` from outside the repository
  (`cd /tmp`), or it delivers your own branch.
- A demo server started from the main checkout takes `STRIPBAY_SELF_UPDATE=off`: only the real server moves that
  checkout. Started from a worktree, it never follows main. Any demo server takes `STRIPBAY_NOTIFY=off`: only the
  real one sends notifications.
- A schema change needs a versioned upgrade in `src/core/db.ts`, tested from the previous schema.
- A change the owner can see gets a preview he can try: `bun scripts/preview.ts <ticket>` from your worktree
  (demo data and a port of its own) prints its URL, and the page of a demo app to capture. Link it on the ticket,
  and run it with `--stop` once the pull request is merged, before the worktree goes.

## Nothing jumps on screen

The owner follows what happens without reading the page again: what changes moves there.

- What appears, leaves or changes place is animated, and what it pushes glides. No row, block or panel pops in or
  out, whatever the reason: his own click, an agent, the server.
- What takes the place of something else (a panel that shows another ticket) turns into it, fast enough for the
  keyboard.
- Lists of tickets move with `web/src/app/glide.ts`, heights with `web/src/app/motion.ts`: use them before writing
  another.
- Look at it frame by frame in a browser, in WebKit too (the engine of Stripbay.app), and attach a clip to the ticket
  (`stripbay clip <url> <out.mp4>`).
- `stripbay clip` lists the frames where something pops: look at each, and fix the real jumps. A change made in
  `--before` is in frame 0 already, where no pop shows: make it later in the clip,
  `document.body.animate([], 300).finished.then(() => …)` runs at 300 ms.

## Where the documentation goes

The public has two pages. `README.md`, on GitHub: what Stripbay is for, one image of it at work, how to get it, what
it touches on a Mac. It stays short, with no technical detail. And the site (`site/`, one static page published by
GitHub Pages, see `docs/site.md`): the tour in images, a main feature per stop.

- How something works (a command, a page, a rule of the server) is written in `docs/`, on the page of its topic,
  never in the README or on the site.
- The README lists no feature: it sends to the site. The site changes when a main feature appears, goes or looks
  different: a stop of its tour. Their images come from the demo: `bun scripts/readme-media.ts` captures them again
  into `docs/images/`.
- Public images show a feature in the timeline of a ticket or in the list of an app, not cut out of the Overview.

## Checks

While working, run only the tests of what you changed. Run `bun run check` once at the end, before `stripbay done` or
a push.

It installs the dependencies (root and `web/`, nothing to install before it in a fresh worktree), then runs the four
of them (`bun test`, `bun run typecheck`, `bun run typecheck:web`, `bunx prettier --check .`) and prints only what
failed.

## After a PR is merged

Changes land through pull requests only, never by a local merge into `main`. The running server follows
`origin/main` by itself, from the main checkout (`/Users/aurelien/Dev/my/docket`, which stays on `main`): within a
minute of the merge it pulls. Run from Stripbay.app (`stripbay --version` names a commit), it then rebuilds the app and
restarts on it, in a few minutes. Run from the sources (`from sources`), it installs, rebuilds the UI and restarts as
the commits require. Nothing to run, only to check: `curl -s localhost:7878/api/update`.

- `current`, on the merged commit: it is in service.
- `blocked` (the main checkout is dirty or not on `main`): do not force it, tell the user.
- `failed`: the previous version keeps running, `stripbay journal --problems --source update` says why. Tell the user,
  and fix it with a new pull request.

Only when the server does not follow main (`null`, or no answer), do it by hand from the main checkout:

1. `git pull --ff-only`. If the main checkout is dirty or not on `main`, do not force it: tell the user.
2. From the app: `bun scripts/run-from.ts app` rebuilds it and starts it again, nothing else to do. From the sources,
   the steps below.
3. `bun install` (root and `web/`) if dependencies changed.
4. `bun run build:web` if `web/` changed (the server serves `web/dist`).
5. Restart the server if `src/` changed: kill the process listening on 7878. Stripbay.app, when it is in the menu
   bar (`stripbay service status`), starts it again within seconds; otherwise run
   `nohup stripbay serve >> ~/.stripbay/server.log 2>&1 &`.

## Releasing a version

Only on a ticket that asks for it. `docs/releasing.md` explains the script, an agent goes this way:

1. One pull request: the version the ticket names in `package.json`, and its section in `CHANGELOG.md`, in the same
   commit (the dry-run test of `bun run check` builds the version of the last commit, and needs its notes).
2. The section, in English: the main changes as the people who use Stripbay see them, never the PR titles. A lead
   sentence for the headline, `### Features` and `### Fixes`, `(#123)` after each item, CI and chores left out. One
   line per paragraph and item, which Prettier keeps: GitHub breaks a release at each newline.
   A patch version (1.4.1) lists its own items, then repeats the section of its minor under `### From 1.4.0`, its
   headings one level down: the app shows only the notes of the version it installs.
3. Before `stripbay done`, from the worktree: `bun scripts/release.ts <version> --dry-run` (GitHub read only). "Not at
   origin/main" is the only refusal expected. Attach its output: the owner reviews the notes in the PR.
4. Once the owner merged it and `curl -s localhost:7878/api/update` is `current` on the merge commit, from the main
   checkout: the dry run again, then `bun scripts/release.ts <version> --notarize <profile>` in the background, about
   3 minutes. `<profile>` is the owner's notarytool keychain profile, kept out of this public repo: ask the owner when
   your memory does not have it. Stuck on "Signing the update": the keychain waits for the owner to allow
   `generate_appcast`, ask it with `stripbay request`.
5. The script checks each file, signature and the feed itself: a look at the release page is enough.
6. A published version stays. Wrong notes: fix `CHANGELOG.md` in a PR, and `gh release edit v<version> --notes-file`
   with the fixed section (the update window of the app keeps the old ones). A broken version: a new patch version.
