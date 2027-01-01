# Lucerna

A self-hosted virtual tabletop for D&D 5e (2014) that takes the GM from any image to a playable
map in minutes, with light and vision computed from the walls.

> **Personal project.** Lucerna is made for personal use and development focuses on features. It may
> have security flaws and it is not meant to be exposed to the internet. Run it only on a network
> you trust.

## Preview

https://imprudent-coding.github.io/Lucerna/ shows, without installing anything, a generated map with
tokens to move and the light and vision demo.

## Status

Early. You cannot play with it yet: there are no accounts, campaigns, map uploads or table.

What exists: the data schemas and the client-server message contract, the light and vision engine
with a demo page, a map view with tokens that only the preview uses, an interface shell in English and Italian, a server with a health endpoint and a
WebSocket handshake, and a Docker image. Smoothness of the demo with a graphics card has not been
measured. The [specification](docs/SPEC.md) describes what is planned.

## Start with Docker

With Docker and Docker Compose, from a clone of the repository:

```sh
echo "LUCERNA_SETUP_CODE=$(openssl rand -hex 16)" >> .env
docker compose up -d --build --wait
```

Then open http://localhost:3000. Only the computer that runs it can connect.

- **The first start** asks for the setup code, which the first command wrote in `.env`, to create the
  administrator. Once an administrator exists the code does nothing, and you can remove it. The
  administrator creates the accounts of the others.
- **Data** is in a Docker volume, mounted at `/data` in the container.
- **Stop** with `docker compose down`. The data stays. Adding `--volumes` deletes it.
- **Change the port** by putting `LUCERNA_PORT=8080` in a file named `.env`, then start again.
  [.env.example](.env.example) lists the settings, including how to open Lucerna to your network.
- **Back up** with the server stopped: copying while it runs can give a damaged copy.

  ```sh
  docker compose stop
  docker compose cp lucerna:/data ../lucerna-backup
  docker compose start
  ```

  Use a new folder name each time, for example with the date, outside the repository. If the folder
  exists, the copy goes inside it and the old data stays on top.

- **Update** with `git pull` and the start command, after a backup.

### Without cloning the repository

**No version has been published yet.** Until the first one, the commands below fail: use a clone.

Each version is published as an image for x64 and arm64 computers. In a new folder, get the compose
file and start it:

```sh
curl -fsSL -o compose.yaml https://raw.githubusercontent.com/imprudent-coding/lucerna/main/compose.image.yaml
docker compose up -d --wait
```

Everything above applies here too, except how to update. After a backup:

```sh
docker compose pull
docker compose up -d --wait
```

This follows the newest version. To stay on one, put its name in `.env`, for example
`LUCERNA_IMAGE=ghcr.io/imprudent-coding/lucerna:1.2.3`. `1.2` follows its fixes only. Prereleases
are used only if named this way.

A clone and the published image use the same volume, so you can move from one to the other on the
same computer, but not run both. Do not go back to an older version without restoring a backup.

## Development

With Node 22.18 or newer and the pnpm version pinned in `package.json`:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @lucerna/server start
```

Then open http://127.0.0.1:3000. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to get pnpm, how to
work with reloading and how to run the checks.

## Demo page

`/demo` shows light and vision on a generated map with 500 wall segments. Drag the tokens, open and
close doors, change the ambient light and choose whose view to see. `/demo?seed=7` opens another
map. It is not part of the game.

## More

- [Specification](docs/SPEC.md)
- [Contributing](CONTRIBUTING.md)
- [Technical decisions](docs/decisions/README.md)

## License

[AGPL-3.0](LICENSE).
