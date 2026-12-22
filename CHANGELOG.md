# Changelog

The main changes of each version of Stripbay.app. Each section is the note of its release on GitHub, and what the app shows before it installs that version.

## 1.4.3

Deleting an agent no longer erases its work: the ticket keeps it, for another agent to take over. And the GitHub CLI is now optional.

### Features

- Only git and Claude Code are required. Stripbay asks for the GitHub CLI (`gh`) only when an app is on GitHub or a pull request is open, with a warning that says how to fix it. (#354)
- When Stripbay cannot read GitHub, an approved ticket that waits for its merge says so, with the reason, instead of "GitHub is checking for conflicts". (#354)
- Dictation runs on Voxtral 3.1, the new version of Mistral's model. The model you chose in Settings stays the same. (#351)
- Agents judge what the agent of another ticket tells them before they act on it. (#352)
- Agents know that a ticket can be any task, such as research, a support case or a text to write, and work without a branch when there is no code to change. (#353)

### Fixes

- When you delete an agent, what it wrote, its files and its branch stay on the ticket. A ticket in review or blocked goes back to Todo when its last agent is deleted, ready for the next one. (#355)
- The card of a deleted agent folds into the launcher that replaces it, instead of vanishing. (#355)

### From 1.4.0

Ask the agent of a ticket a question without disturbing it, and see where a ticket stands from its top: what its agent is doing while in progress, what it came to once done.

#### Features

- Ask on the side, on the page of a ticket, asks its agent a question the way `/btw` does in Claude Code: a copy of its session answers once in the timeline, and the agent itself is told nothing. Follow up under the last answer to keep the thread going. (#310, #311, #326)
- A ticket in progress shows at its top what its agent was asked, its last steps and its last words, each at their time. (#314, #322)
- A done ticket sums up at its top what was done and what is left to do, written by Claude once things settle. Write again redoes it. (#317)
- Tickets with a scheduled start wait in a Scheduled section under Todo, soonest first. (#325)
- When a new Stripbay.app version is out, the sidebar says so, and Install opens the update window. (#331)
- Each comment sent to an agent keeps its own Delivering, then Delivered receipt, so earlier ones no longer look lost. (#327)
- Pinch to zoom and pan images in the media viewer, double click to zoom in or back. (#309)
- An agent can attach a whole folder, a report with its pages, scripts and data, which opens at its `index.html`. (#312)
- Clips filmed by `stripbay clip` are MP4 videos that loop among the images like GIFs, much lighter on the page. It also lists the frames where something pops. (#329, #320, #316)
- The conversation sheet and dialogs slide in and out smoothly, in Stripbay.app too. (#321)

#### Fixes

- A click on a notification opens its ticket in place, without reloading the window or losing the page you were on. (#333)
- Stripbay.app no longer grows to gigabytes of memory as you open and close tickets. (#313)
- Typing no longer lags on a ticket showing big animated GIFs. (#328)
- A horizontal two-finger swipe scrolls the page instead of going back or forward. (#330)
- The page no longer goes blank after sending from the comment box of a ticket. (#324)
- Answered summaries, questions and requests keep their color in the timeline. (#332)
- Scheduled starts in another year show that year. (#323)
- An agent resumed from the main checkout keeps its model, effort and steps in its panel. (#308)

## 1.4.2

Agents run on the new Claude models, Opus 5.6 and Sonnet 5.6. The report of a done ticket is much shorter.

### Features

- You choose Haiku, Sonnet, Opus or Fable, and Claude Code runs its latest version. The next models will not need an update of Stripbay, only an up to date Claude Code. (#349)
- Your presets, your scheduled tickets and the helper models move to the latest versions by themselves. (#349)
- The card of an agent names the exact version it runs on, such as Opus 5.6. (#349)
- `--model` of the `stripbay` command takes `haiku`, `sonnet`, `opus` or `fable`, no longer the full id of a version. (#349)
- The report at the top of a done ticket now lists only its side effects (a deploy, a restart, a setting changed in production, a message sent) and what is left to do. With neither, it is one line. (#348)
- Reports written before this version no longer show. Write its conclusion, on the ticket, writes a new one. (#348)

### From 1.4.0

Ask the agent of a ticket a question without disturbing it, and see where a ticket stands from its top: what its agent is doing while in progress, what it came to once done.

#### Features

- Ask on the side, on the page of a ticket, asks its agent a question the way `/btw` does in Claude Code: a copy of its session answers once in the timeline, and the agent itself is told nothing. Follow up under the last answer to keep the thread going. (#310, #311, #326)
- A ticket in progress shows at its top what its agent was asked, its last steps and its last words, each at their time. (#314, #322)
- A done ticket sums up at its top what was done and what is left to do, written by Claude once things settle. Write again redoes it. (#317)
- Tickets with a scheduled start wait in a Scheduled section under Todo, soonest first. (#325)
- When a new Stripbay.app version is out, the sidebar says so, and Install opens the update window. (#331)
- Each comment sent to an agent keeps its own Delivering, then Delivered receipt, so earlier ones no longer look lost. (#327)
- Pinch to zoom and pan images in the media viewer, double click to zoom in or back. (#309)
- An agent can attach a whole folder, a report with its pages, scripts and data, which opens at its `index.html`. (#312)
- Clips filmed by `stripbay clip` are MP4 videos that loop among the images like GIFs, much lighter on the page. It also lists the frames where something pops. (#329, #320, #316)
- The conversation sheet and dialogs slide in and out smoothly, in Stripbay.app too. (#321)

#### Fixes

- A click on a notification opens its ticket in place, without reloading the window or losing the page you were on. (#333)
- Stripbay.app no longer grows to gigabytes of memory as you open and close tickets. (#313)
- Typing no longer lags on a ticket showing big animated GIFs. (#328)
- A horizontal two-finger swipe scrolls the page instead of going back or forward. (#330)
- The page no longer goes blank after sending from the comment box of a ticket. (#324)
- Answered summaries, questions and requests keep their color in the timeline. (#332)
- Scheduled starts in another year show that year. (#323)
- An agent resumed from the main checkout keeps its model, effort and steps in its panel. (#308)

## 1.4.1

A quoted review or a very long word no longer pushes the page of a ticket out of its column.

### Features

- In review, Blocked and Waiting on others list the last updated ticket first, so a ticket left untouched for days sinks to the bottom. (#342)

### Fixes

- A comment holding long lines of code, or a word longer than its line, stays inside the ticket column instead of spilling under the sidebar or making the page scroll sideways. (#346)
- The ticket page no longer jumps in Stripbay.app when you send a follow-up. (#337)
- Cancel and close goes back to the list first, then the ticket glides from In review to Closed, like Approve. (#345)
- The last words of an agent in the progress banner are signed Claude. (#335)

### From 1.4.0

Ask the agent of a ticket a question without disturbing it, and see where a ticket stands from its top: what its agent is doing while in progress, what it came to once done.

#### Features

- Ask on the side, on the page of a ticket, asks its agent a question the way `/btw` does in Claude Code: a copy of its session answers once in the timeline, and the agent itself is told nothing. Follow up under the last answer to keep the thread going. (#310, #311, #326)
- A ticket in progress shows at its top what its agent was asked, its last steps and its last words, each at their time. (#314, #322)
- A done ticket sums up at its top what was done and what is left to do, written by Claude once things settle. Write again redoes it. (#317)
- Tickets with a scheduled start wait in a Scheduled section under Todo, soonest first. (#325)
- When a new Stripbay.app version is out, the sidebar says so, and Install opens the update window. (#331)
- Each comment sent to an agent keeps its own Delivering, then Delivered receipt, so earlier ones no longer look lost. (#327)
- Pinch to zoom and pan images in the media viewer, double click to zoom in or back. (#309)
- An agent can attach a whole folder, a report with its pages, scripts and data, which opens at its `index.html`. (#312)
- Clips filmed by `stripbay clip` are MP4 videos that loop among the images like GIFs, much lighter on the page. It also lists the frames where something pops. (#329, #320, #316)
- The conversation sheet and dialogs slide in and out smoothly, in Stripbay.app too. (#321)

#### Fixes

- A click on a notification opens its ticket in place, without reloading the window or losing the page you were on. (#333)
- Stripbay.app no longer grows to gigabytes of memory as you open and close tickets. (#313)
- Typing no longer lags on a ticket showing big animated GIFs. (#328)
- A horizontal two-finger swipe scrolls the page instead of going back or forward. (#330)
- The page no longer goes blank after sending from the comment box of a ticket. (#324)
- Answered summaries, questions and requests keep their color in the timeline. (#332)
- Scheduled starts in another year show that year. (#323)
- An agent resumed from the main checkout keeps its model, effort and steps in its panel. (#308)

## 1.4.0

Ask the agent of a ticket a question without disturbing it, and see where a ticket stands from its top: what its agent is doing while in progress, what it came to once done.

### Features

- Ask on the side, on the page of a ticket, asks its agent a question the way `/btw` does in Claude Code: a copy of its session answers once in the timeline, and the agent itself is told nothing. Follow up under the last answer to keep the thread going. (#310, #311, #326)
- A ticket in progress shows at its top what its agent was asked, its last steps and its last words, each at their time. (#314, #322)
- A done ticket sums up at its top what was done and what is left to do, written by Claude once things settle. Write again redoes it. (#317)
- Tickets with a scheduled start wait in a Scheduled section under Todo, soonest first. (#325)
- When a new Stripbay.app version is out, the sidebar says so, and Install opens the update window. (#331)
- Each comment sent to an agent keeps its own Delivering, then Delivered receipt, so earlier ones no longer look lost. (#327)
- Pinch to zoom and pan images in the media viewer, double click to zoom in or back. (#309)
- An agent can attach a whole folder, a report with its pages, scripts and data, which opens at its `index.html`. (#312)
- Clips filmed by `stripbay clip` are MP4 videos that loop among the images like GIFs, much lighter on the page. It also lists the frames where something pops. (#329, #320, #316)
- The conversation sheet and dialogs slide in and out smoothly, in Stripbay.app too. (#321)

### Fixes

- A click on a notification opens its ticket in place, without reloading the window or losing the page you were on. (#333)
- Stripbay.app no longer grows to gigabytes of memory as you open and close tickets. (#313)
- Typing no longer lags on a ticket showing big animated GIFs. (#328)
- A horizontal two-finger swipe scrolls the page instead of going back or forward. (#330)
- The page no longer goes blank after sending from the comment box of a ticket. (#324)
- Answered summaries, questions and requests keep their color in the timeline. (#332)
- Scheduled starts in another year show that year. (#323)
- An agent resumed from the main checkout keeps its model, effort and steps in its panel. (#308)

## 1.3.0

The Overview moves instead of jumping, and wide screens get put to use: a ticket opens beside the list of its app, and the Overview gives its Activity a column of its own.

### Features

- On a window of 2152 px and more, a ticket picked in the list of an app opens on its right, and the list stays put. Answer, approve and follow its agent there, `Esc` lets go of it, Open ticket goes to its page. In Stripbay.app, View > Actual Size with Option held shows the page as on a 2560 px screen, to try it on a laptop. (#301)
- From 1872 px wide, the Overview puts Activity and the sessions running without a ticket in a column on the right of the sheet, instead of under the rack. (#306)
- Nothing in the Overview jumps anymore: a strip that arrives, leaves, changes place or goes behind a pile glides there, and the sheet turns from one strip to the next. (#302)
- The sheet of the strip in hand is as tall as what it says instead of the whole rack, comes down beside a strip low in the rack, and glides to each new height: a long ticket, images, Show more. (#305)

### Fixes

- `localhost` stays on Stripbay when another program takes its port in IPv6: the app window and the browser no longer land on that program. (#304)
- A ticket opened from another ticket starts at its top, instead of following the end of the previous one. (#301)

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
