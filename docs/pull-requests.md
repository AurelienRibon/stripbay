# Pull requests

A pull request belongs to Stripbay from its first to its last minute. So does a merge request of GitLab: Stripbay calls
it a pull request too, and all of this page holds for both ([GitLab](#gitlab) has what differs). The agent keeps three
gestures:

| The agent                                | Stripbay                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------- |
| `stripbay done --pr "<message>"`         | pushes the branch, opens the PR (never a draft), links it to the ticket |
| `stripbay claim`                         | says where the PRs stand, then what GitHub says of them as it comes     |
| `stripbay resolve <thread>... "<reply>"` | answers the review threads (signed "Claude here 👋") and resolves them  |

A ticket has as many pull requests as it takes (a follow-up after a send back), and a pull request may cover
several tickets: `stripbay done` handles the pull request of the branch it is run from, opening it or pushing to it.
`stripbay pr <url> <id>...` links one opened elsewhere. The server reads their state, CI, reviews, threads and conflicts
with the [GitHub CLI](https://cli.github.com) (`gh`, logged in), or `glab` on GitLab, when a ticket is opened, every
minute for open tickets, and on the refresh button. One about to change (a conflict to resolve, GitHub still checking
for one, an approved ticket waiting for its merge) is read every 10 seconds, until nothing new was read of it for 15
minutes.

What an agent has to act on is journaled on the tickets of the pull request, once each and whole, and `stripbay claim`
reports it: a red CI (per head commit, with the checks that failed and the end of their log as files), a conflict
with the base branch, a review with the threads it wrote in, a comment. What agents write themselves (it opens with
"Claude here") is left out. An agent told of a red CI or of a merge that is blocked shows as fixing it. Told once its
pull request is merged or closed, any of them is one line for information, with nothing to do. The owner's words
always come before what GitHub said, in the claim and in the prompt of a resumed session.

```
 agent: stripbay done --pr "<message>" ──> review ──> you: Approve ──> done
          push, PR opened and linked                    │
                                                        │
                    Stripbay merges each open PR ◄────────┘   squashed under the PR's title, branch deleted
                      ├─ CI still running        waits, merges when it is green
                      ├─ conflict, red CI,       never forced: shown on the ticket and in Needs you,
                      │  draft, changes          reported by stripbay claim, merged once fixed and pushed
                      │  requested
                      └─ shared with another     waits until that ticket is approved too
                         ticket
                               │
                    10 minutes after everything went quiet
                               ▼
                    Stripbay tidies up: worktree, local branch, branch on origin
```

| Merge mode          | Approve                                         | Who merges |
| ------------------- | ----------------------------------------------- | ---------- |
| Automatic (default) | Closes the ticket, Stripbay merges its open PRs | Stripbay   |
| By hand (per app)   | Disabled until every PR of the ticket is merged | You        |

Only the owner approves: an agent setting `done` merges nothing, and neither does a pull request linked after the
approval. Merging on GitHub yourself leaves the ticket where it is: its PR shows as merged, and the merge, with its
commit, is journaled on the ticket for the agent listening on it. Agents never merge. `$STRIPBAY_GH` overrides the `gh` binary.

Once a pull request is merged, by Stripbay or seen merged on GitHub, the local checkout of its app (every path of the
app) follows `origin/main` the way the server follows its own: fast-forwarded when it is on main, clean and has no
local commits, left alone otherwise, with the reason in the [journal](journal.md).

Stripbay tidies up after a pull request once every ticket it covers is closed, nothing was journaled on them for ten
minutes and the sessions that worked on them are gone or idle since as long. It stops what still runs in the worktree
(a preview left behind), removes the worktree, the local branch, and the branch on origin while it is still on the
last commit of the pull request. It never forces: uncommitted changes, commits that never reached the pull request, a
session sitting in the worktree or the main checkout being on the branch leave everything in place, with the reason on
the ticket. A pull request closed without merging only loses its worktree.

Cancel and close, next to Approve, drops the ticket: it goes to Closed, and Stripbay closes its open pull requests on
GitHub without merging, branches kept. So does dropping it from the status menu. A pull request another open ticket
still covers stays open. From the ticket's page, Approve and Cancel and close both take you back to the list first,
where the ticket moves to its new section half a second later.

Shift-click on Approve closes the ticket and leaves its open pull requests as they are, for a pull request others take
on while you move on: Stripbay merges none of them, and in an app merged by hand it works before the merge. Holding
Shift over the button turns it to "Close, leave PR open". The timeline marks it "PR left open", and the agent is told
not to merge it.

A summary to review comes with a comment field: what you write there leaves with the button you click. With Approve
it tells the agent what to do next, once the pull request is merged (deploy it, check that the server starts). Send
back needs one, Cancel and close takes it as the reason.

## GitLab

A repository is on GitLab when its `origin` is on a host the [GitLab CLI](https://docs.gitlab.com/cli/) (`glab`) is
logged in to: gitlab.com or your own, whatever its name. `glab auth login --hostname <host>` is all there is to set up.

| `origin` is on a GitLab, and `glab` | What `stripbay done` does                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------- |
| Is logged in to it                  | Pushes the branch and opens its merge request                                   |
| Has a login that expired            | Refused, nothing pushed: the agent asks the owner to log in again               |
| Is missing, or was never logged in  | Leaves the branch here: Stripbay [merges it locally](#without-github-or-gitlab) |

Log `glab` in to a host, and the next `stripbay done` of its repositories opens merge requests. A ticket already waiting
for its local merge keeps it, unless it is handed over again.

What differs from GitHub:

| On GitLab                                      | In Stripbay                                                                               |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `!12`                                          | PR #12. Only the title of the squash commit says `(!12)`, which GitLab links              |
| The pipeline                                   | The CI. A job allowed to fail is left out, a pipeline waiting for a manual job runs still |
| Several comments in a review                   | Told one by one: GitLab does not say which were sent together                             |
| A project with merge commits                   | The squash commit, then the merge commit of GitLab on top                                 |
| Unresolved threads, a rebase the project wants | The merge is tried, refused by GitLab, and its reason shown on the ticket                 |

`$STRIPBAY_GLAB` overrides the `glab` binary.

## Without gh

`gh` is optional. Only a repository on GitHub needs it, and only its owner hears of it:

| `gh` missing, or logged out                          | What Stripbay does                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| No app on GitHub, no pull request open               | Nothing: Settings lists it as optional                                   |
| An app on GitHub, or a pull request still open       | A warning in the sidebar and in Settings, with the command that fixes it |
| `stripbay done` on a branch of a GitHub repository   | Refused, nothing pushed: the agent asks the owner to set `gh` up         |
| Approve on a ticket whose pull request is still open | The ticket closes, the merge waits for `gh`: the pull request says why   |

## Without GitHub or GitLab

A repository whose `origin` is on neither (another host, a folder), or that has none, gets no pull request: the
work goes straight into the default branch on this machine, so that it always holds the latest version, with no git
to know.

```
stripbay done ─▶ branch kept here, nothing pushed ─▶ review ─▶ Approve ─▶ squash commit made aside (merge-tree)
                                                                          │
              main fast-forwards in the checkout that has it  ◀───────────┘
              (git refuses rather than overwrite a file changed by hand there)
```

| What happens                   | What Stripbay does                                                       |
| ------------------------------ | ------------------------------------------------------------------------ |
| Approve                        | Merges at once, the commit named by `--pr`, else by the ticket title     |
| Conflict, file changed by hand | Nothing touched: told once on the ticket, the agent resumed to repair it |
| Repaired on the branch         | Merged at the next round, within a minute                                |
| Work at rest                   | Worktree and branch removed, as after a pull request                     |

Worktrees there are cut from the local default branch, where the work lands.

A folder in no git repository becomes one at the first agent launched in it, so that it works the same way:

| The folder of the app                       | At the launch                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| In a repository                             | Nothing to do                                                             |
| Holds repositories (the parent of several)  | Nothing: the agent works in it and makes its worktree in the one it picks |
| The home folder, or 20,000 files / 500 MB + | No repository: the agent works in the folder itself, why on the ticket    |
| Anything else                               | `git init` on main, the folder in a first commit, told on the ticket      |

The first commit comes after a `.gitignore` that keeps dependencies, builds, caches, secrets (`.env*`, keys) and the
worktrees of the agents out of git, and names each file over 10 MB. A `.gitignore` the folder had stays after it, with
the last word. Where git has no name on the Mac, the repository goes by Stripbay's. An app is refused a path where no
folder is.
