# 0015: Accounts

## Context

The server must know who is asking before it runs any command. It is a small computer at home, sometimes
behind a proxy with HTTPS. Note 0009 left two questions open: what stops a hostile site, and who can
take all the connections.

## Decision

No framework and no new package: `node:http` and `node:crypto` are enough for some twenty routes.

### First administrator

`LUCERNA_SETUP_CODE` has at least 12 characters. It works while no administrator exists, and this is checked
again in the transaction that creates the first one. A damaged user counts as an administrator, so
damage cannot open the setup again.

### Passwords

- **scrypt** of `node:crypto`, with N = 2^15, r = 8, p = 3: 32 MiB, one of the equivalent choices of OWASP.
  Argon2id would be the first choice, but Node has it only from version 24.7, and we support 22.
- **The costs are in the hash**, as in `$scrypt$ln=15,r=8,p=3$salt$key`. When `COST` in `passwords.ts`
  grows, each hash is replaced after the next login, which does not wait for it. If there is no place in the
  queue, the one after tries again. Logins that were checking the old hash in the meantime are still right.
- **A hash of lower costs takes the same work**, or a quick answer would tell that the name exists.
- **Two at a time**, off the main thread, so at most 64 MiB. Others wait, up to 20; beyond that the answer
  is `too_many_attempts`. Browsers and users already known have a queue of their own that goes first.
- **From 12 to 256 characters**, after Unicode NFKC, without other rules. Login has no minimum.

### Sessions

The cookie has 32 random bytes, and the table `logins` only their SHA-256, with the user and the expiry: 30 days
after login, whatever the use. `sessions` in the database are those of the table, another thing.

- **Cookie:** `HttpOnly`, `SameSite=Strict`, `Path=/`. Over HTTPS also `Secure`, and its name starts with
  `__Host-`; then the plain one is not accepted.
- **Login** always makes a new token, and ends the session that the browser had. Each user keeps 20 sessions:
  one more ends the oldest.
- **These end all the sessions of a user:** disabling, a new role, a new password, logging out everywhere.
  After changing their own password, users get a new session in the same answer.
- **The user is read from the database at every request,** and again after waiting for a hash. So someone
  removed in the meantime can no longer do anything.

**Sockets.** `/ws` needs a session, or answers 401. Only `/ws/players`, for the players' screen, does not. `Sockets.end(ids)` in `socket.ts` closes the sockets of the
sessions that ended, with close code 4001 (`SESSION_ENDED` in `packages/schema`): the client must sign in
again, not reconnect. It removes the `message` listeners at once. Before each message and at each ping the
server reads if the session is still in the database: so those that expire, or that another program ended, run no
more commands, and are closed within 15 seconds. Each user can have 20 of the 100 connections.

### Login attempts

| Counted by                                   | At once | Then one every |
| -------------------------------------------- | ------- | -------------- |
| Address; for IPv6, its /64 network           | 10      | 60 s           |
| Name, even one that does not exist           | 30      | 10 s           |
| Browser that already signed in with the name | 10      | 60 s           |

- **Nobody can be locked out from one address:** it has fewer attempts than a name, and gets them back more slowly.
- **Many addresses** can use up those of a name for as long as they go on. A browser that already signed in
  with that name has a cookie, `lucerna_device`, and is counted only by the third row. The cookie
  opens nothing and stays after logout.
- **The known browsers are in the table `devices`**, as hashes: 20 for each user, and one more forgets the one used
  least recently. A new password forgets them all. Otherwise, whoever knew the old one could collect cookies, each
  with its own attempts on the new one.
- **Right passwords do not count.** The setup code and one's own current password have limits like the first row.
- **Memory is fixed:** keys go by a secret hash into 65,536 places, 512 KiB for each limiter. Two keys can share a
  place, but checking passwords is too slow to fill a visible part of them. A restart forgets the counts.
- A wrong name, a wrong password and a disabled account get the same answer after the same work.

### Requests from other sites

Every route that changes something needs an `Origin` that the socket would accept too, and no
`Sec-Fetch-Site` other than `same-origin`. So a program without `Origin` is refused. With HTTPS known
from the proxy, the origin must be HTTPS. DNS rebinding, left open by note 0009, gains nothing: the
cookies belong to the real name, and the setup needs its code.

### Proxies

`X-Forwarded-For` and `X-Forwarded-Proto` count only if the connection comes from an address in
`LUCERNA_TRUSTED_PROXIES`. The first list is read from the end, skipping trusted addresses, because the client
can write the start. The second counts for its last value. `X-Forwarded-Host` is never used: the proxy must
keep `Host`, as note 0009 says.

### Recovering an administrator

`reset-password <name>` is an argument of the server program itself, so the image needs nothing more. It gives an
administrator a new password and enables the account. Whoever can run it can already change the whole database, so
it asks for nothing else.

- **The password is the first line of the standard input.** At a terminal it is asked and not shown. In the
  arguments it would stay in the history and in the list of the processes, so it is refused there.
- **It works beside the running server**, in one transaction of SQLite. The server needs no message: requests and
  messages read the session from the database, and the sockets are closed at the next ping.
- It never creates nor migrates a database, because a migration would change it under a running server.
- The attempts on that name are in the memory of the server and are not reset: a restart forgets them.

### Roles

An administrator does what a GM does, on their own campaigns only. A campaign of someone else is `not_found`,
like a missing one. The last active administrator cannot be disabled or demoted.

**To add a route:** add it to a list in `apps/server/src/api` with its `access`, its schemas to
`packages/schema/src/api.ts`, and who can call it to `ACCESS` in `api.test.ts`, which fails without it. In
`run`, call `caller()` after every wait.

## Consequences

- Behind a proxy with HTTPS that is not in the list, everything works, but the cookies are not `Secure` and all
  clients share one address. The log warns once.
- With Docker, connections can seem to come from the gateway of its network instead of the real address.
  Then they share the attempts too.
- An administrator who forgets the password needs another administrator, or someone who can run the command.
- After the update that adds `devices`, the browsers already known count as new until their next login.
- An administrator can set their own password without the current one, like that of anyone else. It ends their
  session too.
- Changing or deleting a campaign tells the open tables (note 0018).
- The players' screen has its own way into the socket, without a session (note 0019).
