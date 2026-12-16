# Journal

The Journal page, between Agents and Settings, lists live what the server does on its own and the problems it meets:
pull requests merged, closed or not read, checkouts pulled, each step of an update, agents launched, resumed or
stopped, sessions cleaned up, notifications sent, tickets rewritten, conclusions of closed tickets written, backups,
internal errors. A line unfolds into what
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
