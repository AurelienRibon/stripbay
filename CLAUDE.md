# Docket

Local ticket manager: Bun + TypeScript + `bun:sqlite` in `src/` (core, CLI, server), Vue 3 + Vite in `web/`,
agent skill in `skill/SKILL.md` (symlinked from `~/.claude/skills/docket`). See `README.md`.

## Never develop on the real data

The owner's tickets live in `~/.docket` and his server runs on port 7878, from the main checkout.

- Develop and test with `DOCKET_HOME=/tmp/docket-demo DOCKET_PORT=7879` (seed: `bun scripts/seed-demo.ts`).
- Serve the demo with `DOCKET_GH=$PWD/scripts/demo/gh.ts`: the server merges pull requests for real with `gh`,
  this stand-in keeps it away from GitHub.
- Serve it with `DOCKET_CLAUDE=$PWD/scripts/demo/claude.ts` too: the server launches agents for real with
  `claude`, and a real agent would work with the owner's `docket`. This stand-in starts none.
- In a worktree, run the CLI as `bun src/cli/main.ts ...`: the `docket` in PATH runs the main checkout's code.
- `docket done` pushes the branch of the folder it is run from and opens its pull request, `docket resolve` writes
  on GitHub: on demo data, run them with `DOCKET_GH` set as above, and `done` from outside the repository
  (`cd /tmp`), or it delivers your own branch.
- A demo server started from the main checkout takes `DOCKET_SELF_UPDATE=off`: only the real server moves that
  checkout. Started from a worktree, it never follows main. Any demo server takes `DOCKET_NOTIFY=off`: only the
  real one sends notifications.
- A schema change needs a versioned upgrade in `src/core/db.ts`, tested from the previous schema.
- A change the owner can see gets a preview he can try: `bun scripts/preview.ts <ticket>` from your worktree
  (demo data and a port of its own) prints its URL, and the page of a demo app to capture. Link it on the ticket,
  and run it with `--stop` once the pull request is merged, before the worktree goes.

## Checks before each commit

`bun run check` installs the dependencies (root and `web/`, nothing to install before it in a fresh worktree),
then runs the four of them (`bun test`, `bun run typecheck`, `bun run typecheck:web`, `bunx prettier --check .`)
and prints only what failed.

## After a PR is merged

Changes land through pull requests only, never by a local merge into `main`. The running server follows
`origin/main` by itself, from the main checkout (`/Users/aurelien/Dev/my/docket`, which stays on `main`): within a
minute of the merge it pulls, installs, rebuilds the UI and restarts as the commits require. Nothing to run, only
to check: `curl -s localhost:7878/api/update`.

- `current`, on the merged commit: it is in service.
- `blocked` (the main checkout is dirty or not on `main`): do not force it, tell the user.
- `failed`: the previous version keeps running, `docket journal --problems --source update` says why. Tell the user,
  and fix it with a new pull request.

Only when the server does not follow main (`null`, or no answer), do it by hand from the main checkout:

1. `git pull --ff-only`. If the main checkout is dirty or not on `main`, do not force it: tell the user.
2. `bun install` (root and `web/`) if dependencies changed.
3. `bun run build:web` if `web/` changed (the server serves `web/dist`).
4. Restart the server if `src/` changed. `docket service status` says whether a LaunchAgent runs it: if so
   `launchctl kickstart -k gui/$(id -u)/dev.docket.server`, otherwise kill the process listening on 7878 and
   run `nohup docket serve >> ~/.docket/server.log 2>&1 &`.
