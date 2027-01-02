# 0018: Synchronization

## Context

The GM's commands must reach every screen of a campaign, and both kinds of screen must recover by
themselves after a lost connection or a restart. Notes 0006 and 0013 have the messages and what a command
does, and note 0012 how it is saved.

## Decision

### Messages

These are the messages since version 2 of the protocol, the first one that runs commands. Version 4 added `edit_scene`
(note 0024).

| From the client               | Answer                                                              |
| ----------------------------- | ------------------------------------------------------------------- |
| `hello`                       | `welcome`                                                           |
| `open_table` with a campaign  | `state` with its revision, then `changes` for as long as it is open |
| `open_players_screen` and key | `view`, then another one each time it is different                  |
| A command                     | `changes` to every GM window, then `accepted` or `rejected` to one  |
| `get_state`                   | `state`, to the window that asked                                   |

- **The opening decides what a connection is**, until it closes, and not the cookie: the GM often has the
  players' screen in a second window of the same browser. So the key arrives in a message, and never in the
  address of a request, which proxies write in their logs.
- The client sends the hello and the opening together, without waiting for the welcome.
- The key of a players' screen is the one in the link of its campaign, on a path of its own (note 0019).
- `accepted` has the ids created, and arrives after the changes of the same command. So the page already
  has the change when it learns that the command succeeded.
- **`alive`** goes to every screen every 15 seconds. WebSocket has its own pings, but browsers hide them
  from the page, and a players' screen that sends nothing would not notice a connection lost in silence. It
  says nothing about the table, as it does not depend on it.

### One command

`Tables` in `apps/server/src/tables.ts` has the open campaigns in memory. For each command it applies, saves in
one transaction, replaces the state in memory, then sends. All of it happens without waiting for anything, so
commands have an order without a queue, and nobody can see a state that is not saved.

- **The state in memory is made from what the storage returns**, not from what the command computed.
- **If anything fails**, the sender receives `internal_error` and the table is read again from the database,
  because a disk that fails does not always tell if it saved. The screens receive the state only if its
  revision is another one. If it cannot be read, the table closes and its screens try again later. With a full
  disk the error is `disk_full`, so that the GM knows what to do; the API answers the same, with the status 507.
- **The arrow keys send `step_tokens`**, one square from where the tokens are when the command arrives, so the steps of two
  windows that move the same token all count. Until the answer, a window shows where it expects them. A drag sends the
  place where it ends, and the last one wins.
- **If another program is writing in the database**, SQLite would wait by stopping the whole server. So a command
  does not wait there: it is tried again every 50 ms, for 5 seconds, and those behind it in the same connection wait
  for it. Then it receives `internal_error`, and so do at once those that waited behind it. In the meantime the
  server answers everyone else.
- **If another program changed the campaign**, the storage refuses with `stale`, and the same happens: the
  windows receive the new state, and the GM repeats the command.
- **The players' view** is made again after each command and sent only if its text is different. Even an
  identical view would tell that something private happened.
- **A table is loaded for its first screen and forgotten with the last one.** Loading takes some tens of
  milliseconds, so keeping it longer would gain nothing.

### Changes without a command

A route that changes a campaign must call `tables.reload(ids)`, and the one that deletes it `tables.close(id)`.
They also pass on `otherCampaigns` (note 0012). The windows receive the whole state: this is rare, and a second
way to describe changes would be one more thing to keep right.

### Recovery

The client is in `apps/web/src/backend/table-connection.ts`.

- **Every connection starts from the whole state.** The server keeps no history and no memory of who was
  connected, so a restart is like any other lost connection.
- **A missing revision** makes the client ask for the state. Until it arrives, other changes are ignored and
  answers are held.
- **Delays** go from half a second to 15 seconds, each at random between half and the whole, and start again
  only after a state. The client tries at once when the browser is online again, and when the page becomes
  visible if the connection is lost or silent. After 37 seconds of silence a connection counts as lost.
- **A command is never sent twice.** If the connection ends before the answer, `send` gives `connection_lost`:
  it is not known whether the command was done, and the state that arrives next shows it. So the server does
  not need to remember the `requestId` of old commands, and nothing happens late, when the GM has already done
  something else.

| Close code                 | Meaning                                                           | The client                                                |
| -------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------- |
| 4004, `TABLE_CLOSED`       | Missing, deleted, of someone else, or the key is wrong            | Stops, with the reason                                    |
| 4001, `SESSION_ENDED`      | The login ended                                                   | Asks `/api/me`, then stops or comes back with the new one |
| 1008 after another version | The page is older or newer than the server                        | Stops, and says to load the page again                    |
| 1013                       | Too many screens or wrong keys, or the GM of the link is disabled | Tries again                                               |
| Any other                  | Restart, network, error                                           | Tries again                                               |

A campaign of someone else gives the same answer as a missing one. A table with damaged data sends
`internal_error` before closing with 4004, because trying again would not help.

A browser does not tell the page why a socket was refused. So after a connection that never opened, the client
asks `/api/me` before trying again.

### Limits

| What                               | Limit                            | Beyond it                                 |
| ---------------------------------- | -------------------------------- | ----------------------------------------- |
| A message                          | 256 KiB                          | Closed with 1009                          |
| Messages of a connection           | 100 at once, then 50 each second | Read more slowly; none is lost or refused |
| A state asked for                  | Counts as 20 more                |                                           |
| Work on a connection without pause | 20 ms                            | The others go first                       |
| A command on a locked database     | 5 s                              | `internal_error`                          |
| From the connection to the opening | 5 s                              | Closed                                    |
| Sent and not yet read              | 1 MiB, plus its largest message  | Cut; the client comes back                |
| Ping                               | Every 15 s                       | Cut if the one before has no answer       |
| Connections                        | 20 for each user, 100 in all     | 503                                       |

256 KiB are enough for 500 tokens placed together and for the longest notes in any alphabet. A key kept pressed
sends about 30 commands each second. Ping counts as not answered only if the data still to be sent is not
decreasing, so that a slow line has time to receive a large state.

## Measures

20 scenes of 500 wall segments and 300 creatures, 60 on the scene shown. Node 22, client and server on the same
computer, from the command of the GM to the message, saving included:

| Command            | Players' view, median | Slowest 5% | Worst |
| ------------------ | --------------------- | ---------- | ----- |
| Move a token       | 4 ms                  | 5 ms       | 9 ms  |
| Show another scene | 6 ms                  | 9 ms       | 12 ms |

Opening a table takes 63 ms for a GM, with 682 kB of state, and 20 ms more for the players.

## Consequences

- `PROTOCOL_VERSION` became 5 with `step_tokens` and `disk_full`.
- To add a command, follow note 0013, and add it to `CROSSED` in `tables.test.ts`, which does not compile without
  it and checks that it cannot reach the campaign of someone else.
- Messages are not compressed. On a slow line the state is the only one that matters: it would become 126 kB
  (note 0013), at the cost of memory for each connection.
- Saving blocks the server, as note 0009 says. With a database locked by another program, commands wait without
  blocking it. The routes of the API that write, which are rare, still block it for up to 5 seconds.
- Changing one's own password ends the session of the page too. The table comes back by itself with the new one.
- With the vision mode `frozen`, `Tables` keeps the last view and sends it first to a screen that reconnects. On a
  slow line the views still waiting give way to the newest (note 0030).
