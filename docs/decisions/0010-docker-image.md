# 0010: Docker image

## Context

Lucerna runs as one container with one data folder, on a personal computer or server that is not exposed
to the internet. It must start with one command from a clean clone.

## Decision

**Running it.** `docker compose up -d --build --wait`, then http://localhost:3000. `compose.yaml` is also
the sample to copy for a clone. Only the computer that runs it can connect: to use it from other devices of a trusted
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

### Publishing

Pushing a tag like `v1.2.3` or `v1.2.3-rc.1` runs `release.yml`, which publishes to
`ghcr.io/imprudent-coding/lucerna`. `compose.image.yaml` runs the result.

- **Before publishing.** The tag must be a version and its commit must be on `main`. All the checks of CI
  run again on that commit. Each image is built and checked by `scripts/test-image.sh` on a computer with
  its own processor, because emulation is slow and hides differences.
- **What is checked is what is published.** The publishing job does not build: it joins the two images in
  a registry of its own and copies the result, so no version has the image of one processor only.
- **Tags.** The full version, `1.2` and `latest`. A prerelease gets only the full version. `1.2` and
  `latest` move only forward: the publishing job runs one at a time and chooses the tags just before
  pushing, from the versions tagged by then. An older version that finishes late, or runs again, does not
  take them back.
- **Permissions.** Only the publishing job can write packages, with the token of the run. From the
  repository it runs only `scripts/release-tags.sh`, and nothing from the dependencies.
- **No signed provenance.** The attestations of GitHub for public repositories depend on Sigstore, an
  external service. The labels record the version and the commit.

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
- From a clone, the image is built for the processor of the computer that builds it, x64 or arm64.
- `compose.yaml` and `compose.image.yaml` repeat each other, so that each works as a single file. The
  image check fails if they differ in more than the image.
- GitHub makes a new package private. After the first release it must be made public once, in the
  settings of the package, or nobody else can download it.
- GitHub keeps one publishing job waiting. If a third release arrives meanwhile, the one that waited is
  cancelled: run it again.
- If the newest version fails its checks, an older one released after it does not get `latest`.
- Publishing the same tag again replaces that version.
