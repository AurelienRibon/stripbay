# Docket

Local ticket manager: Bun + TypeScript + `bun:sqlite` in `src/` (core, CLI, server), Vue 3 + Vite in `web/`,
agent skill in `skill/SKILL.md` (symlinked from `~/.claude/skills/docket`). See `README.md`.

## Never develop on the real data

The owner's tickets live in `~/.docket` and his server runs on port 7878, from the main checkout.

- Develop and test with `DOCKET_HOME=/tmp/docket-demo DOCKET_PORT=7879` (seed: `bun scripts/seed-demo.ts`).
- Serve the demo with `DOCKET_GH=$PWD/scripts/demo/gh.ts`: the server merges pull requests for real with `gh`,
  this stand-in keeps it away from GitHub.
- In a worktree, run the CLI as `bun src/cli/main.ts ...`: the `docket` in PATH runs the main checkout's code.
- A schema change needs a versioned upgrade in `src/core/db.ts`, tested from the previous schema.

## Checks before each commit

`bun test`, `bun run typecheck`, `bun run typecheck:web`, `bunx prettier --check .`

## After a PR is merged

Changes land through pull requests only, never by a local merge into `main`. The running server picks a merged
change up once this is done, from the main checkout (`/Users/aurelien/Dev/my/docket`, which stays on `main`):

1. `git pull --ff-only`. If the main checkout is dirty or not on `main`, do not force it: tell the user.
2. `bun install` (root and `web/`) if dependencies changed.
3. `bun run build:web` if `web/` changed (the server serves `web/dist`).
4. Restart the server if `src/` changed. `docket service status` says whether a LaunchAgent runs it: if so
   `launchctl kickstart -k gui/$(id -u)/dev.docket.server`, otherwise kill the process listening on 7878 and
   run `nohup docket serve >> ~/.docket/server.log 2>&1 &`.
