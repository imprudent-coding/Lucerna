# 0009: Server foundation

## Context

One process serves the interface, the API and the socket, and keeps everything in one folder. What is
decided here stays under accounts, campaigns and synchronization, which come in phase 2.

## Decision

**Running it.** `pnpm build`, then `pnpm --filter @lucerna/server start`. Settings are environment
variables only, listed in `.env.example`. All the wrong ones are reported together and stop the start.
Logs are one line of JSON for each event, without addresses, names or contents of messages.

**HTTP is `node:http`**, without a framework: there are three routes. The built interface is read into
memory at startup, and a request only looks up its exact path in that map. No request reaches the disk,
so no path can lead out of the folder. Links in the folder are ignored. Only files with a hash in the
name are cached for long.

**Content security policy.** Everything from the same origin, with no `unsafe-inline` or
`unsafe-eval`. `pixi.js/unsafe-eval`, which despite the name replaces generated code with plain
functions, is imported next to PixiJS.

**Database library: `better-sqlite3`**, at an exact version. It is stable and works on Node 22 and 24. The
alternative, `node:sqlite`, needs no package, but is still a release candidate in Node 24 and under
active development in 22. Only `database.ts` opens the database, so changing later stays cheap.

The package contains ready binaries that do not depend on the version of Node, for Linux (glibc and musl),
macOS and Windows, on x64 and arm64. It has no install script, so pnpm needs no permission for it.

**Files for production**, in the same relative places as in the repository:

- `apps/web/dist`
- `apps/server/dist` and `apps/server/package.json`
- `apps/server/node_modules/better-sqlite3`, as a real folder and not the link that pnpm makes:
  `package.json`, `LICENSE`, `lib` and, in `prebuilds`, the binary of the image: `linux-x64.node` or
  `linux-arm64.node`, with `linuxmusl` instead of `linux` on Alpine. Its sources and its dependency
  `node-addon-api` are only for compiling.

**Migrations** are a list of names and SQL texts in `migrations.ts`, so they are in the bundle. The
version of the database is its `user_version`, which SQLite writes in the same transaction as the
migration. It is read again under the lock, so two processes that start together do not repeat one. A
failed one is undone and stops the start; those before it in the same start remain. A database with a
higher version than the list is refused before anything is written.

**Errors** are codes of `packages/schema`. `/health` answers 503 with `internal_error` when the database
cannot be read; the cause is only in the log, once for each change.
Other refusals, such as 404, have only the HTTP status and no body.

### Socket

The path is `/ws`.

- **Origin.** Browsers let any site open a socket to any address, but always send the `Origin` of the
  page. Its host must be the same as the `Host` header, and a request without it is refused.
  - Behind a reverse proxy this works if the proxy passes the original `Host`. Caddy and Traefik do;
    nginx needs `proxy_set_header Host $http_host`.
  - Otherwise, set `LUCERNA_ALLOWED_ORIGINS`. Then only the listed origins are accepted.
  - Only hosts are compared, not `http` with `https`, because the proxy usually ends TLS.
    `X-Forwarded-*` headers are ignored.
  - It does not stop DNS rebinding, where a hostile site makes its own name point to this server: then
    `Origin` and `Host` agree. Only the list of origins stops it. Now there is nothing to steal, but this
    must be decided again with accounts.
- **Handshake.** A hello within 5 seconds, or the error code and close code 1008.
- **Role.** Without accounts, every client is treated as `players_screen`, the role that can do least.
  It gets the welcome of that screen, and everything it sends later is answered `forbidden` without
  being read. So no reply has a `requestId`, which that screen does not have in its messages.
- **Limits.** 64 KiB for each message, enough for a turn order of 500 creatures: beyond that `ws`
  closes with the standard code 1009 and no message. 100 connections: beyond that, 503. A ping every
  30 seconds, which must be answered before the next. A client with more than 1 MiB of unread answers
  is dropped.
- **Closing.** A client silent until the timeout is cut at once. Any other has one second to answer the
  close, so that it cannot keep its place.

**Stopping.** On SIGTERM and SIGINT sockets are closed with code 1001. After one second the connections
still open are cut, then the database is closed.

### Backups

The pragmas are WAL, `synchronous = FULL`, foreign keys on and a wait of 5 seconds for a busy file. With
WAL, recent changes are in `lucerna.db-wal` and not yet in `lucerna.db`. So:

- **With the server stopped**, copying the folder is a complete backup. A clean stop merges the WAL
  into the main file; after a crash, copy the `-wal` file too, as it has the last changes.
- **With the server running**, a plain copy can catch the files at different moments and be damaged.
  Stop the server first, or use a snapshot of the whole volume, which is taken in one instant.

`FULL` keeps confirmed changes after a power cut. WAL needs a local disk: the data folder must not be on a
network share.

## Consequences

- Make a backup before updating: after a migration, the previous version of Lucerna refuses the database.
- SQLite calls are synchronous and block the server while they run. Queries must stay small.
- A new build of the interface is served after a restart. In development, Vite serves it and passes
  `/health` and `/ws` to the server.
- Anyone who reaches the server can take all 100 connections. Accounts must come with limits of their own.
- zod checks at startup if it can generate code. The policy blocks it and zod goes on without, but browsers
  count a policy violation. `z.config({ jitless: true })` would avoid the check.
- A command to back up while running, with the `backup` function of `better-sqlite3`, can be added when needed.
