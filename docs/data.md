# Where data lives

```
$STRIPBAY_HOME (default ~/.stripbay)
├── stripbay.db                   SQLite: apps, tickets, events, artifacts, sessions, pull requests, journal
├── artifacts/<ticketId>/<file>   copies of attached files, named <eventId>-<name>: a folder keeps its files as
│                                 they are, and opens at its index.html. `.thumbnails/` beside them holds the
│                                 copies of big animated GIFs the thumbnails of the UI play, 336 pixels high
├── pins/<app>/<file>             copies of the artifacts pinned to the page of an app, under their own name, with
│                                 their `.thumbnails/` too
├── backups/stripbay-<date>.db    daily snapshots of stripbay.db, the 7 most recent
├── server.log                    output of the server started by Stripbay.app or `stripbay open`
├── port                          the port the server took because another program had 7878, none on 7878
├── desktop-app.sha256            what the sources built Stripbay.app from (the app is in ~/Applications), none for a package
├── chat/                         where the agent of the chat runs: `session` names its conversation, `files/`
│                                 holds what you attached to it
└── .env                          the settings, set from the Settings page: `MISTRAL_API_KEY`, `OPENAI_API_KEY` and
                                  `TRANSCRIBE_MODEL` for dictation,
                                  `CLI_AGENT_MODEL` and `CLI_AGENT_EFFORT` for the agents the CLI starts,
                                  `CHAT_AGENT_MODEL` and `CHAT_AGENT_EFFORT` for the chat,
                                  `HELPER_<NAME>_MODEL` and `HELPER_<NAME>_EFFORT` for each helper (`REWRITE`,
                                  `CONCLUSION`, `EXPLANATION`, `BRANCH`),
                                  `THEME`, `HIDE_PRIVATE`, `LAST_AGENT_MODEL` and `LAST_AGENT_EFFORT` for what
                                  the pages remember (the browser keeps none of it)
```

The server writes a backup when it starts, then once a day while it runs (`VACUUM INTO`, consistent even during
writes). To restore one, stop the server and copy it over `stripbay.db` (remove `stripbay.db-wal` and `stripbay.db-shm`).
Artifact and pin files are not in the snapshots.
