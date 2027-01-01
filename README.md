# Lucerna

A self-hosted virtual tabletop for D&D 5e (2014) that takes the GM from any image to a playable
map in minutes, with light and vision computed from the walls.

> **Personal project.** Lucerna is made for personal use and development focuses on features. It may
> have security flaws and it is not meant to be exposed to the internet. Run it only on a network
> you trust.

## Status

Early. You cannot play with it yet: there are no accounts, campaigns, map uploads or table.

What exists: the data schemas and the client-server message contract, the light and vision engine
with a demo page, an interface shell in English and Italian, a server with a health endpoint and a
WebSocket handshake, and a Docker image. Smoothness of the demo with a graphics card has not been
measured. The [specification](docs/SPEC.md) describes what is planned.

## Start with Docker

With Docker and Docker Compose, from a clone of the repository:

```sh
docker compose up -d --build --wait
```

Then open http://localhost:3000. Only the computer that runs it can connect.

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
