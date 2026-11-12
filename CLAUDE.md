# Docket

Local ticket manager: Bun + TypeScript + `bun:sqlite` in `src/` (core, CLI, server), Vue 3 + Vite in `web/`,
agent skill in `skill/SKILL.md` (symlinked from `~/.claude/skills/docket`). See `README.md`.

## Never develop on the real data

The owner's tickets live in `~/.docket` and his server runs on port 7878, from the main checkout.

- Develop and test with `DOCKET_HOME=/tmp/docket-demo DOCKET_PORT=7879` (seed: `bun scripts/seed-demo.ts`).
- In a worktree, run the CLI as `bun src/cli/main.ts ...`: the `docket` in PATH runs the main checkout's code.
- A schema change needs a versioned upgrade in `src/core/db.ts`, tested from the previous schema.

## Checks before each commit

`bun test`, `bun run typecheck`, `bun run typecheck:web`, `bunx prettier --check .`

## After merging into main

The running server only picks the change up once this is done, from the main checkout:

1. `bun install` (root and `web/`) if dependencies changed.
2. `bun run build:web` if `web/` changed (the server serves `web/dist`).
3. Restart the server if `src/` changed. `docket service status` says whether a LaunchAgent runs it: if so
   `launchctl kickstart -k gui/$(id -u)/dev.docket.server`, otherwise kill the process listening on 7878 and
   run `nohup docket serve >> ~/.docket/server.log 2>&1 &`.
