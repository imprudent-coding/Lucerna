# 0010: Docker image

## Context

Lucerna runs as one container with one data folder, on a personal computer or server that is not exposed
to the internet. It must start with one command from a clean clone.

## Decision

**Running it.** `docker compose up -d --build --wait`, then http://localhost:3000. `compose.yaml` is also
the sample to copy. Only the computer that runs it can connect: to use it from other devices of a trusted
network, set `LUCERNA_HOST=0.0.0.0` in `.env`.

**Base image: `node:24-slim`**, the official one, with its exact version and digest. The same Debian is
used to build and to run, so the binary of `better-sqlite3` matches. Alpine would be smaller, but Node
publishes its builds for musl only as unofficial ones.

**Contents.** The files listed in note 0009, except the source map of the server, which contains the
sources. npm, Yarn and Corepack are removed from the base image: this does not make it smaller, because
they remain in its layers, but nothing in the container can run them.

**Licenses.** `LICENSE` is in `/app`. Vite writes the notices of the packages in each bundle, which go in
`/app/licenses`. It does so in a second build, because in the first one the file would end up among
those of the interface.

**User 1000:1000**, which is `node` in the base image and usually the first user of a Linux computer. The
numbers are fixed: changing them would make existing volumes unwritable.

**Data in `/data`**, a named volume in `compose.yaml`. Docker gives a new one the owner of the folder
in the image. `docker compose down` keeps it, `down --volumes` deletes it.

**Limits.** The rest of the file system is read-only, apart from a `/tmp` in memory for SQLite. The
container has no capabilities and cannot gain privileges.

**Check.** `pnpm test:image` builds the image and checks it, in CI too. It uses its own project name and
a free port, and removes only what it created.

### Using a folder instead of the volume

With a bind mount, such as `./data:/data`, the folder keeps the owner it has on the computer. Docker
creates a missing one as root, and then the server stops with "unable to open database file". So, before
the first start on Linux:

```sh
mkdir -p data && sudo chown 1000:1000 data
```

To use another user, set `user:` in `compose.yaml` and give the folder to that user. With rootless Docker
the numbers in the container are not those of the computer: `docker run --rm --user 0 -v ./data:/data
--entrypoint chown lucerna-lucerna 1000:1000 /data` sets the right ones. The folder must be on a local
disk, as note 0009 explains.

## Consequences

- Security updates of Node and Debian arrive only by changing the version and the digest together in the
  `Dockerfile`.
- Updating Lucerna is `git pull` and the same command again, after a backup.
- The image is built for the processor of the computer that builds it, x64 or arm64.
- Publishing the image on version tags is a separate task.
