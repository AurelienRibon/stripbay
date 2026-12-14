# Changelog

The main changes of each version of Stripbay.app. Each section is the note of its release on GitHub, and what the app shows before it installs that version.

## 1.2.1

Nothing jumps in the Overview anymore: strips glide in and out of the rack, and the sheet turns from one ticket to the next. The rest is what 1.2.0 brought: the Overview as a strip board, where you answer the strip in hand right beside the rack, without opening its ticket.

### Features

- In the Overview, a strip that arrives, leaves or changes designator is animated: its place opens, it flies there, then the gap it left closes, as in the ticket list of an app. The sheet turns from one strip to the next instead of switching at once. (#302)
- On a very wide window, a ticket picked in the list of its app opens beside the list, which stays as it is to pick the next one from. (#301)
- The Overview is one rack of strips under Needs you, In progress and Done today, each with its count. The strip in hand is joined to a sheet: what the agent wrote, the box to answer it, then the ticket and its last steps. `j` and `k` walk the strips, Enter goes to the answer box. (#298)
- Reset ticket, next to Move and Delete, starts a ticket over as it was just written: its timeline, sessions, worktrees and branches go, its title and description stay. For a description or an app that turned out wrong once an agent was at work. (#296)
- Apps without GitHub work like the others: once you approve a ticket, its work merges into the local main instead of staying on its branch. (#285)
- An app folder that is not a git repository becomes one at its first agent launch, with a careful `.gitignore` and a first commit, so its agents get worktrees too. (#288)
- New moves land in Your last moves with the same motion as new tickets in the list. (#284)

### Fixes

- Stripbay.app starts on a free port when another program already has 7878, instead of staying on "Server not answering". Your theme and the private apps toggle now live with the server: set them again once after this update. (#294)
- Dictation keeps working after Stripbay.app updates itself, instead of "Nothing was heard". (#292)
- Only one Stripbay.app runs per server: no more second icon in the menu bar. (#291)
- The Agent panel of a ticket no longer jumps or blinks while the ticket opens, and the timeline no longer blinks when a comment is delivered. (#287, #289)
- The tickets you create show in Your last moves. (#286)

## 1.2.0

The Overview becomes a strip board: what waits on you in every app sits in one rack, and you answer the strip in hand right beside it, without opening its ticket.

### Features

- The Overview is one rack of strips under Needs you, In progress and Done today, each with its count. The strip in hand is joined to a sheet: what the agent wrote, the box to answer it, then the ticket and its last steps. `j` and `k` walk the strips, Enter goes to the answer box. (#298)
- Reset ticket, next to Move and Delete, starts a ticket over as it was just written: its timeline, sessions, worktrees and branches go, its title and description stay. For a description or an app that turned out wrong once an agent was at work. (#296)
- Apps without GitHub work like the others: once you approve a ticket, its work merges into the local main instead of staying on its branch. (#285)
- An app folder that is not a git repository becomes one at its first agent launch, with a careful `.gitignore` and a first commit, so its agents get worktrees too. (#288)
- New moves land in Your last moves with the same motion as new tickets in the list. (#284)

### Fixes

- Stripbay.app starts on a free port when another program already has 7878, instead of staying on "Server not answering". Your theme and the private apps toggle now live with the server: set them again once after this update. (#294)
- Dictation keeps working after Stripbay.app updates itself, instead of "Nothing was heard". (#292)
- Only one Stripbay.app runs per server: no more second icon in the menu bar. (#291)
- The Agent panel of a ticket no longer jumps or blinks while the ticket opens, and the timeline no longer blinks when a comment is delivered. (#287, #289)
- The tickets you create show in Your last moves. (#286)

## 1.1.0

No more Anthropic API key: everything Stripbay asks Claude now runs on your Claude login, like your agents.

### Features

- The ticket rewrite, branch names and the plain-words explanation of a refused call go through Claude Code on your Claude login. The Ticket rewrite card is gone from Settings: there is nothing left to set. (#280)
- With a mouse plugged in, the classic scrollbars of macOS no longer take room from the page or shift the layout. Trackpad scrollbars are untouched, and the wheel and keys still scroll. (#276)

### Fixes

- Your last moves list every gesture: comments, answers, tickets sent back and launches no longer vanish once the ticket is approved. (#278)

## 1.0.0

The first release of Stripbay.
