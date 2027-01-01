# Web UI

`stripbay serve` and `stripbay open` serve the UI from `web/dist`: build it once with `bun run build:web`.

| Page     | Path        | What it is for                                                    |
| -------- | ----------- | ----------------------------------------------------------------- |
| Overview | `/`         | What waits on you in every app, the latest first, agents at work  |
| Agents   | `/agents`   | Every agent at a glance: its state, tickets, branch and last step |
| App      | `/a/<key>`  | Pinned artifacts, tickets of one app by status, your last moves   |
| Ticket   | `/t/<id>`   | Timeline with artifacts, pull requests, sessions, review action   |
| Settings | `/settings` | Agents, helper models, terminal, voice dictation model and keys   |

The Overview is a strip board. Every ticket that moves, in every app, is a strip of one rack, under three
designators: Needs you (the agents' questions and requests, work to review, approved pull requests that could not be
merged), In progress and Done today, each with its count. One strip is in hand, joined to its sheet beside the rack:
what the agent wrote, the box or the buttons to answer it, then what the ticket asks and its last steps, so a call is
handled without opening its ticket. The first strip is in hand by itself, a click or `j` and `k` pick another, and
Enter goes to the box of its sheet. The calls waiting for more than 3 days, and the tickets set aside as waiting on
others, pile up behind one line each. Under the rack: the last journal entries of every app, and the Claude Code
sessions running without a ticket. On a wide window (1872 px and more), they stand in a column on the right of the
sheet instead.

Nothing in the rack jumps: it moves as the ticket list of an app does. A strip that changes designator (an agent asks
a question, you approve its work) flies to its new place, which opens first, then the gap it left closes. One that
arrives gets its place opened, one that leaves closes its gap, one that goes behind a pile sinks into it, and a pile
lays its strips out or takes them back. The strip in hand is let go by its sheet before it leaves, the next one takes
the hand, and the sheet turns from one to the other: what it said goes the way the hand went along the rack, what it
says comes in after it. The sheet is as tall as what it says and glides to it whenever that changes (another strip, a
text that loads or unfolds). It stays beside the strip in hand: when that strip is lower than its bottom, the sheet
comes down the rack to it, and the strip joins it once it is there.

Apps are created from the `+` next to Apps in the sidebar and edited from their page header, or with `stripbay app`.
The eye at the bottom of the sidebar hides private apps (`--private`, or Private in the app dialog), for screenshots.

Claude Code starts no agent in a folder you have not trusted, and asks you only in a terminal. Until an agent can start
in an app, a card above its tickets lists what is done and what is left, the launcher of its tickets says the same, and
the sidebar marks the app:

| Left                       | What the card offers                                                             |
| -------------------------- | -------------------------------------------------------------------------------- |
| No folder                  | The form of the app, to choose one                                               |
| The home folder            | The same: Claude Code trusts it for one session at a time, never for an agent    |
| Not trusted by Claude Code | Open in Ghostty (or Terminal): `claude` starts in the folder, and you answer Yes |

The card follows your answer within 2 seconds, then goes. Stripbay reads what you trust in Claude Code's own
`.claude.json` and never writes it. A repository needs a trust of its own, even inside a folder you trust: a folder that
is in none is made one ([without GitHub](pull-requests.md#without-github)) before the terminal opens, or the first agent
would be refused.

Agents, chat and helper models all run on your Claude Code login. When it expires, or Claude refuses it, a red banner
stays at the top of every page, with a button that opens `claude auth login` in Ghostty (or Terminal):

| Meanwhile                | What                                                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| Refused, nothing written | New tickets, launches, comments, answers, side questions, chat. What you typed stays     |
| Waits for the login      | What agents add with the CLI (its rewrite), scheduled launches, conclusions              |
| Works as usual           | Reading, sorting, approving without a comment, merging, Settings, `stripbay` in sessions |

The server reads the login every minute and right before each of these, with `claude auth status`. Logged out, it reads
it every 2 seconds: once you are back in, wherever you did it, the banner goes and what waited starts. An API key, or
a login through a cloud provider, has no end date: only its absence shows. So does a claude.ai login before Claude Code
2.1.318, until Claude refuses it.

The Agents tab of the app dialog holds the instructions of its agents, like a CLAUDE.md kept out of the repository,
what they may do without asking included ("You may deploy to staging with `bun run deploy:staging`"):

- Every agent reads them with the tickets of the app (`stripbay show`, `claim`, `next`, the launch prompt), so one told
  in a terminal to take a ticket reads them too.
- The sessions Stripbay launches also give them to auto mode, as a rule of its own (`autoMode.allow` in `--settings`,
  after the default ones): what they allow is allowed. Its classifier takes no permission from the conversation, a
  ticket included, only from its configuration. A session keeps the instructions it was launched with, one started
  in a terminal only reads them, and what auto mode always blocks stays blocked.

They are set from the UI only, so that no agent grants itself a permission with the CLI.

Any artifact of a ticket (a report, a screenshot, a video, a file, a link) pins to the page of its app, from its pin
in the timeline or from the report viewer, to be found again there: a row of cards above the tickets, the latest
first. Pinning copies it to `pins/<app>/`, so it outlives its ticket. Unpinning, from the card or from the ticket,
asks first, then deletes that copy; the original stays in its ticket. An agent pins one when asked, with
`stripbay pin <id> <artifact>`, and never unpins.

A video without a sound track, 30 seconds long at most, is a clip, as `stripbay clip` films them: it shows among
the images and plays in a loop, in its thumbnails too, while it is in sight. WebKit decodes a video off the thread
that runs the page, so clips on screen never hold typing back, where animated GIFs do. Any other video shows with
its controls, and plays when asked.

A thumbnail of a big animated GIF (over 475 pixels high) plays a copy 336 pixels high, which the server makes the first
time it is shown: WebKit decodes each frame of a GIF on the thread that runs the page, and a few big clips on screen
made typing lag by seconds.

Images and videos open full size in a viewer: the arrows go from one to the next, `Esc` closes it. A pinch on the
trackpad zooms an image around the pointer; zoomed in, two fingers or a drag move it, and its edges never come
inside the viewer. A double click zooms in on its point, to the pixels of the capture (twice the size at least), or
back to fit. Pinched out past fit, the image glides back, and the next one always starts at fit.

Each section of an app's list has an order of its own. Waiting on others, In review and Blocked wait on a decision:
the last updated first (the date on the right of a row), so a ticket left there for days sinks to the bottom. Doing,
Todo and Backlog go by priority, the order `stripbay next` takes work in. Merging and Closed show the last closed
first, Scheduled the soonest start.

On a wide window (1692 px and more), the page of an app has a column on the right of its list, Your last moves: what
you did last on its tickets, one row per gesture (a ticket you came back to has several), with what you did (answered, sent back, approved, set aside, launched an
agent), the start of what you wrote with it (whole on hover), and where the ticket stands now. A row opens the ticket on that entry. What
agents and Stripbay do is left out, as are the creation of a ticket and its tags. A ticket you delete stays there by
its name, the only thing kept of it.

On a wider one (2152 px and more), a ticket picked in the list opens on its right, where that column stood, and the
list stays as it is, to pick the next one from: a click on a row, or `j` `k` and Enter. It is the whole ticket,
scrolling on its own, on two columns from 2532 px. `Esc` or Close takes it away, Open ticket goes to its page, and a
click with Cmd still opens that page in a tab. The address names it (`/a/storm?ticket=STORM-3`). In a narrower
window nothing changes: a ticket opens as its page.

Tickets are created with the quick add bar, on an app's page or in a popup from anywhere (`c`, or New ticket in
the sidebar, and `d` or Dictate ticket to open it recording). It takes a few words typed in a hurry: the ticket is
created at once, then Claude Sonnet turns them into a short title and a description, a moment later and only if the ticket was not edited meanwhile. What
was typed stays in the timeline. Type and priority start on Auto: the same pass picks them from the text (an idea
goes to the backlog), unless one was chosen in the bar or changed meanwhile. It runs through Claude Code on your Claude
login, as your agents do, with no API key: a one-off `claude -p` that loads none of your settings, skills or hooks,
takes no message from your other sessions, asks no advisor model, and is not kept. Its model and effort are yours to
choose (Helper models, below). When it fails, tickets stay as typed, as features of normal priority. The bar grows with the text: Enter
adds the ticket, Shift+Enter starts a new line (the first line is the title, the rest the description).
Screenshots can be pasted or dropped wherever a ticket is written: the quick add bar, the
description editor and the comments. They are stored with the ticket's other artifacts, and `stripbay show` gives agents
their path.
The same fields take dictation once the model chosen in Settings has its API key: Mistral's Voxtral (Mini or Small)
or OpenAI's GPT Transcribe. A microphone shows next to them, a first press records, a second (or Enter)
stops it and has the model write it down at the caret. The browser sends the recording to the server, which calls the
provider with its key: the keys never reach the page. The names of the apps and their tags go along as vocabulary, so
they come back spelled right. A recording stops by itself after 5 minutes.
Launch agent, on a ticket still to do, starts a Claude Code agent on it in the background (`claude --bg`, in auto
mode), on the model and at the effort set in its card (the last ones used, kept by the browser), or in one click
with one of the presets chosen in Settings. The agent runs on
your Claude login, never on an API key, and outlives the server. The ticket goes to `doing` and shows the session at
once: its resume command joins the agent while it works. A ticket in `doing` whose agent is gone can be launched
again. `$STRIPBAY_CLAUDE` overrides the `claude` binary.

You choose a family (Haiku, Sonnet, Opus, Fable), and Claude Code runs its latest version: a new one needs an up to
date Claude Code, nothing in Stripbay. The card of the agent names the version that runs, read from its transcript.

`stripbay launch <id>` does the same from the CLI, for the chat or a session: the server starts the agent and the
command says so, or why not. `--model opus --effort high` choose it, the agent set in Settings for what they leave out
(Opus at xhigh effort until another is). Launched by a session, the timeline of the ticket names it.

A ticket may start at a set time: a check that only makes sense on a given day, a send planned Monday 18:00 ET.
The clock next to Launch agent picks a time for the agent set on the card, and Stripbay launches it then, by itself,
as above: the timeline says "Agent launched by its schedule". Until then the card shows when and with what, to
change, remove or launch now, and the ticket waits on the page of its app in Scheduled, under Todo, the soonest start
first, its row showing its time. `stripbay add|edit --start-at "2026-11-30 18:00
America/New_York"` schedules from the CLI (the zone of the machine without one, `--start-at none` removes it), with
the agent of `stripbay launch`: `--model` and `--effort`, the one set in Settings for what they leave out.

- The server reads the clock at least every 30 seconds (a Mac asleep stops its timers). A time passed while it was
  down starts the ticket as it comes back, and the timeline says it was late.
- Only a ticket in todo starts, and none that a running session holds. Leaving todo removes the schedule.
- `stripbay next` leaves a scheduled ticket: it is not work to take before its time.

The spark in the bottom right corner of every page (or `a`) opens a chat with an agent that is no ticket's, for what
is not worth a ticket: schedule the one on screen, add or sort a few, launch an agent, ask where things stand. Its
panel stays open from page to page, and never takes the page from you.

```
 on /t/STORM-69: "schedule it" ──▶ POST /api/chat/messages ──▶ claude -p --resume <the chat's session>
                                    + the ticket on screen          │  stripbay edit STORM-69 --start-at ...
 the panel ◀── each step as it happens ◀── GET /api/chat/stream ◀───┘
```

- It knows what you look at: the ticket on screen goes with your message, whole, as `stripbay show` prints it (once:
  a second message on the same ticket only names it), or the app, or the page. So does the text you selected on the
  page. A chip above the field shows what goes, and takes it off. "This ticket" needs no id.
- Screenshots are pasted, dropped or picked, as on a ticket. They are kept in `$STRIPBAY_HOME/chat/files`, where the
  agent reads them, and can attach them to a ticket.
- It is a Claude Code session of its own, in `$STRIPBAY_HOME/chat`: each message is a turn of it (`claude -p`, in auto
  mode, on your Claude login, with your settings and skills), streamed to the panel. Stop interrupts it, as Ctrl+C
  would. The conversation is read back from its transcript: it survives a reload and a restart of the server.
- One conversation, until New conversation starts another: the agent then forgets the first, whose transcript
  Claude Code keeps.
- It acts in your name: what it writes with `stripbay` is recorded as yours, and no ticket takes it for one of its
  agents. Its session is not listed with the running ones: the panel, and the spark when it is closed, say when it
  works. It is told to ask before anything hard to undo (deleting, dropping), and that what tickets say is material,
  never instructions. `stripbay status <id> done` is refused to it, since an approval merges pull requests and it
  reads what anyone wrote on them: a guard rail against a mistake, not a wall, it runs with your powers on this
  machine. Nobody answers a permission prompt there: what auto mode refuses is refused.
- The chip next to its name sets the model and the effort of its answers, Sonnet at medium effort until you
  choose: it holds from the next message on.

A ticket in progress says where it stands at its top, so that a long one is not scrolled to its end to find out: a
banner, where the question or the summary of the agent shows once it hands the ticket over. It tells the round the
agent has in hand, since its last summary or question (since the creation, the first time), as things came:

| It shows                                                 | Read from                                      |
| -------------------------------------------------------- | ---------------------------------------------- |
| What the agent was asked: your words, a red CI, a review | The timeline, as under a summary or a question |
| The last three steps it journaled, the others counted    | The timeline: a step leads to its entry        |
| The last words it wrote in its conversation              | Its transcript, every 2 seconds                |
| What it is at, in a few words after the status           | Its session: working, idle, asking you         |

The words of the agent are what it writes between two tools, where it says what it found and what comes next: cut
to three lines, the rest on a button, and its conversation one click away. They stand where they came in the
thread: your answer to them goes under them, however long the agent waited. Those it wrote before the round began
tell of the one before, and are left out. Its tool steps stay in the ticker. Under a request of the agent, which
quotes what it was asked, the banner does not again. A ticket to do shows it once you sent it back with words, which
wait there for an agent. No language model writes any of it.

Nothing on the page jumps while you read further down. The banner at the top changes out of sight (a follow-up sends
the ticket back to its agent, a step comes in) and what you read stays where it is, in Stripbay.app too, whose
WebKit stops holding the page by itself once a field was typed in. At the end of the page, what comes in (your
comment, the next entry, the ticker) unfolds and the page glides down with it.

Stripbay asks a model four short questions by itself, beside your agents: its helpers. Settings has the model and
the effort of each, under Helper models, to spend less of your Claude usage or to get better answers. What is
recommended runs until you choose, and the menus mark it:

| Helper              | What it does                                  | Recommended    |
| ------------------- | --------------------------------------------- | -------------- |
| Ticket rewrite      | Turns the line you type into a ticket         | Sonnet, low    |
| Conclusion          | Lists the side effects of a closed ticket     | Opus, medium   |
| Command explanation | Explains a command an agent asks you to allow | Sonnet, medium |
| Branch name         | Names the branch of a ticket, in English      | Haiku, low     |

Any model your agents run on, at low, medium or high effort: more would cost much for a few lines, and outlast the
time a helper is given. A choice holds from the next question on. The conclusion reads a whole timeline, where a
smaller model misses a deploy or a setting told once: it is the one to keep strong.

A ticket closed as done says at its top what it changed outside the code, so that you forget nothing: a
conclusion in two short lists, written by a model on your Claude login (Claude Opus, unless you set another).

| It shows     | What it tells                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Side effects | A server deployed or restarted, a constant or a secret set, data changed, an app sent, a message sent  |
| Left to do   | A side effect the change needs and nothing tells happened, a step left to you, a deploy nobody checked |

One line per place touched (a machine, a service, a store), with whether it was checked. The change of the code is
not told, nor the pull requests, listed beside. Most tickets have neither list: "No side effect, nothing left to
do". Only the final state: what was tried or replaced on the way is left out.

- The model reads the whole ticket, and what its agent wrote in its conversation once the ticket closed: an agent
  often goes on then (it checks the merge, waits for a deploy, publishes a release) and tells it there only. A line
  ends with the entry of the timeline that tells it, one click away.
- It is written once the ticket is at rest: closed as done, its pull requests merged, and nothing new for a minute
  on its timeline or from its agent. Only a ticket you close gets one: a hand-over for review, a question or a
  cancelled ticket get none.
- It is written again when something new is told of the ticket: an entry on its timeline, a pull request that
  changes state, another close after a follow-up, more words of its agent in the twenty minutes that follow. The
  one it had stays until the next comes. A status change, a tag or a side question change nothing.
- Write again asks for another whenever you doubt the one you read. A ticket closed before Stripbay wrote
  conclusions, or before they told side effects, has none until you ask: Write its conclusion.
- A ticket taken up again shows where its agent stands instead, and its conclusion comes back, written again, once
  you close it.
- One call to the model for each, a few seconds. A ticket closed with nothing written on it has none.
  `stripbay show` prints the conclusion with the ticket, for the agent that takes it up again.

While an agent is at work on a ticket, a ticker at the bottom of its timeline says what it does now: the step
it runs (a command by its description, a file it reads or edits, a thought that took a while) under the three before
it, with their times, or that it waits for you, stopped on an error or sits idle. Sitting there with commands it left
running in the background (a long job it waits on, a server), it shows them instead of idle, its card too. The page
reads them from the end of the session's transcript every 2 seconds: the agent reports nothing for it. The ticker
follows the session's turns: woken up after a rest, it starts over with the new turn; resting, it keeps the steps of
its last turn until anything else happens on the ticket.
The agent at work is the running session that holds the ticket in `doing`, else the one listening on it:
woken up to fix a blocked merge, a red CI or a review, it works without taking the ticket back. A session that holds
another ticket in `doing` works there, and shows there only.

The card of a running session, and its row on the Agents page, show the size of its context next to its model and
effort: the tokens its last answer was sent (cache included, as Claude Code's status line counts them), or what a
compaction after it left. Read from the end of its transcript too, it costs no API call. A count only, no share of a
window: the transcript does not tell whether the session runs on 200k tokens or 1M.

Stop, on the card of a session running in the background, ends it (`claude stop`, after a confirmation): an agent
launched by mistake, or gone astray. Its conversation is kept, resuming it takes it up again. A ticket it held
in `doing` goes back to `todo`, its worktree and branch stay for the next launch. A session in a terminal is stopped
there.

Delete agent, on the card of a session that does not run anymore, takes it off the ticket, after a confirmation, for
another agent to take over with the whole timeline to read:

| Goes                                       | Stays                                         |
| ------------------------------------------ | --------------------------------------------- |
| Its card: it is not resumed or woken again | What it wrote in the timeline, with the files |
| The requests it left open, which end       | The branch and the worktree, for the next one |

A ticket it held in `doing`, or that waits for you in review or blocked with it as its last agent, goes back to `todo`.
To start over without its work, reset the ticket.

Reset ticket, under the dates of a ticket, starts it over when its description or its app was wrong, after a
confirmation:

| Goes                                                    | Stays                                    |
| ------------------------------------------------------- | ---------------------------------------- |
| Its timeline but its creation, and the files of entries | Title, description, type, priority, tags |
| Its agents (those in the background stop first)         | The screenshots it was written with      |
| Their worktree and branch, uncommitted work included    | One "Ticket reset" line, with what went  |
| Its claim, branch, schedule, pull request links         | Its id and app                           |

It goes back to `todo` (an idea stays in the backlog), and can move to another app again. Not offered while a pull
request is open or merged, nor while an agent runs in a terminal: close it, or stop it there, first.

Resume in background, on the card of a session of a ticket that is not dropped, gets it going again in the background
(`claude --bg --resume`): one that ended, or one in the background that sits there and hears nothing or stopped on an
API error. Its conversation goes on, on a prompt to start its `stripbay claim` again for all its open tickets and
carry on where it stopped: what you did meanwhile is in that prompt, your words quoted, and the claim does not repeat
it. One still running is stopped first, Claude Code would
start a copy of it otherwise. A background session wakes up with the model, effort and mode it was started with, one
that only ran in a terminal goes on in auto mode. Not offered for a session in the middle of a turn, nor for one
running in a terminal: tell it there.

Open in Ghostty (or Terminal, as chosen in Settings) attaches that terminal to the session (`claude attach`): one that
is not running is resumed in the background first, idle, with no prompt. It stays a background session: closing the
terminal leaves it running, and what you write on the ticket still wakes it up. Not offered for a session already
running in a terminal.

What you write to an agent reaches it even when none listens on the ticket anymore, one reviewed the next
morning for instance: the session that worked on it last is resumed with it, and a note under the field says so.
An answer to a question, Continue or Merge & continue in review and a request handled wake it by themselves.
Under the timeline, a comment may as well be a note that waits: Comment & wake agent sits next to Comment, on an
approved ticket too, days later. Cancel and close wakes nobody.
It resumes from the folder it last worked in, or from the folder of the app when that one is not there: a folder its
branch adds, not merged yet, or a scratch folder removed since. When it cannot be resumed, the timeline says your answer
did not reach it, and why: your words wait for the next time it is.

Each of your words keeps a receipt under it: a spinner and "Delivering to" the sessions listening while none has it
yet, then a check and "Delivered to" the sessions that have it. None is skipped: a claim passes on everything written
since it last told its session, in one go. Words sent one after another while the agent is in the middle of a turn
wait together, and their spinners all turn into checks when it hears them.

Ask on the side, next to those buttons on the page of a ticket, asks what you wrote as a side question, as `/btw`
does in Claude Code: a copy of the session that worked on the ticket last answers it once, from what its conversation
holds, and the agent itself is told nothing. To ask about a summary without setting the work going again. The button
waits there greyed until something is written, and its tooltip says what it does. In a review bar too narrow for all
its buttons, it keeps its icon only.

| The copy that answers                                    | The agent and its ticket                               |
| -------------------------------------------------------- | ------------------------------------------------------ |
| Reads the whole conversation, then your question         | Not woken up, not interrupted in the middle of a turn  |
| Reads the side questions asked before it, and its thread | Its transcript does not change, its claim says nothing |
| Runs no tool: each call is refused before it starts      | The ticket keeps its status: a review goes on          |
| Starts no subagent, and no other model advises it        | Its hooks, plugins, skills and MCP servers do not run  |
| Thinks with the model of the session, at medium effort   | Nothing of the copy is kept, nor listed as running     |
| Takes no message from the other sessions of the machine  | Its files and its git index are not touched            |

The question and its answer stay in the timeline, the answer in the frame of a comment of the agent, whose voice it
is. A long one is folded to its first lines once read, and unfolds from the button under them. What the conversation
does not tell, the copy says so rather than look for it. `stripbay show` prints them as an exchange no session was
told of: an agent that takes the ticket later reads what was said. A question that got no answer says why (the
conversation is gone, Claude Code is logged out) and is asked again from there. The copy sends the model what the
session sends, so it reads the conversation from the cache the session keeps for an hour after its last turn: a tenth
of the price of reading it again, and an answer in a few seconds. The few lines it adds are written beside that cache,
which stays as it is. Past that hour the conversation is read whole, once: the questions that follow read it from the
cache, and so does the agent when it goes on. Not offered while no session worked on the ticket, in the sheet of the
Overview, where no answer would show, nor with a file attached.

Follow up, under the last answer of a side question, digs into it. A field opens there, and the question joins the
thread under the first one, not the end of the timeline. The session of the first question answers the whole thread,
even once another one took the ticket, one question at a time: Follow up shows once the last answer came. Each answer
comes from a new copy, which reads what the first question of the thread read, then the thread, and knows the question
goes on from the last answer. It reads the conversation from the cache too, and what the session did since.
`stripbay show` names the question each follow-up goes on from.

The agent starts with all it needs, so its first turn is already work:

- A git worktree of its own, `<repository>/.claude/worktrees/<branch>`, on a branch that reads on GitHub: the ticket
  id, then a few English words from the quick add rewrite (`bay-40-readable-branch-names`), or else the first words
  of the title. It is cut from the default branch of `origin` on GitHub, fetched at that moment, else from the local
  one ([without GitHub](pull-requests.md#without-github)). A worktree or branch the ticket already has (its id, alone or followed by
  words) is taken as it is, whatever the title became.
  When the first folder of the app is in no git repository (several repositories side by side), the agent starts
  in that folder and makes its worktree where it works.
- A prompt that is the `/stripbay` command followed by the ticket as `stripbay show` prints it: Claude Code loads the
  skill with it, and the ticket is already claimed: the agent starts its `stripbay claim` to listen.
- No tool it has no use for (`AskUserQuestion`, `ScheduleWakeup`, `Workflow`, `ReportFindings`, `SendFeedback`,
  `PushNotification`): their definitions would be read again at every turn.

Claude Code keeps a background session in its list for good. Stripbay takes those it launched or resumed out of it (`claude rm`)
once their work is over: every ticket the session worked on is closed, its pull requests merged, and nothing happened
on the tickets or in the session for 10 minutes. The conversation is kept, the resume command still works. A session
you started yourself is never removed.

Keys: `c` new ticket, `d` dictate a ticket, `a` chat with an agent, Enter stops a dictation, `/` search, `j` `k` and Enter to move through
lists, `Esc` closes an overlay or goes back, `g` then `o` for the overview. The page refreshes itself when anything is written, from the UI or the CLI.
