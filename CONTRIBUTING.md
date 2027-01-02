# Contributing

Read [AGENTS.md](AGENTS.md) too: it has the rules for code, content, commits, issues and pull
requests. They apply to everyone.

## Setup

You need Node 22.18 or newer (`.nvmrc` has the version used by CI) and the pnpm version pinned in
`package.json`.

```sh
pnpm install --frozen-lockfile
```

If you do not have pnpm, install any recent version with `npm install --global pnpm`: inside the
repository it switches to the pinned one by itself. The message about packages awaiting approval can
be ignored.

To work with reloading, run these two commands in two terminals and open http://localhost:5173:

```sh
pnpm --filter @lucerna/server dev
pnpm --filter @lucerna/web dev
```

The server keeps its development data in `apps/server/data`. Settings are
optional: [.env.example](.env.example) lists them, to copy into a `.env` file. To use another server port in development, set `LUCERNA_PORT` in the
shell of both terminals: the web server does not read `.env`.

## Commands

Run `pnpm check` before opening a pull request. [AGENTS.md](AGENTS.md#commands) lists the checks and
how to run one of them alone. Other commands:

| Command                                   | Use                                          |
| ----------------------------------------- | -------------------------------------------- |
| `pnpm --filter @lucerna/schema generate`  | Regenerate the JSON Schema of the scene file |
| `pnpm --filter @lucerna/engine bench`     | Time the light and vision engine             |
| `pnpm --filter @lucerna/web measure:demo` | Time the demo page in a browser              |

`measure:demo` looks for a Playwright installed outside the repository: see the top of
[the script](apps/web/scripts/measure-demo.ts).

### Browser test

`pnpm test:browser` builds everything, then uses the GM screen and the players' screen in Chromium, with
the real server and an empty data folder. It never downloads the browser: install it once with
`pnpm exec playwright install --only-shell chromium`.

To run it again without building, or to see what happens:

```sh
pnpm exec playwright test --config tests/browser --headed
```

When it fails, the screenshots and the trace are in `node_modules/.browser-test`, and in CI in the
`browser-test` artifact of the run. Open a trace with `pnpm exec playwright show-trace <trace.zip>`.

Each phase adds its own `phase-N.spec.ts` in `tests/browser`, made of the functions in `steps.ts`,
`editor.ts` and `drawing.ts`. See [note 0023](docs/decisions/0023-browser-test.md).

## Layout

| Path                | Content                                                                 |
| ------------------- | ----------------------------------------------------------------------- |
| `apps/web`          | Interface (React); PixiJS only in `src/rendering`                       |
| `apps/server`       | HTTP, WebSocket and database                                            |
| `packages/schema`   | Schemas of files, entities and messages                                 |
| `packages/engine`   | Geometry, light, vision and the test map generator                      |
| `packages/table`    | Commands applied to the state of a table, and the players' view of it   |
| `skills/map-import` | Map detection skill, not written yet                                    |
| `eslint`, `tests`   | Local lint rules and their tests                                        |
| `tests/browser`     | Test of both screens in a real browser                                  |
| `docs`              | [Specification](docs/SPEC.md) and [decisions](docs/decisions/README.md) |

## How to

### Add a text or translation

Add the key to both `en.json` and `it.json` in `apps/web/src/i18n`, use it with `t("key")`, and run
`pnpm i18n:check`. Italian terms follow the glossary of the specification. See
[note 0007](docs/decisions/0007-interface-translations.md).

### Add a database migration

Append it to `MIGRATIONS` in `apps/server/src/migrations.ts`. Never change, move or remove a
released one. See [note 0009](docs/decisions/0009-server-foundation.md).

### Add an error code

1. Add it in `packages/schema/src`: to `SceneErrorParams` in `errors.ts` for files and entities, or
   to `protocolErrorSchema` in `protocol-errors.ts` for refused messages.
2. Add its text under `errors` in `en.json` and `it.json`, and any new parameter word under
   `errorTerms`.
3. For a file or entity code, add a sample to `apps/web/test/describe-error.test.ts`.

See notes [0002](docs/decisions/0002-scene-file-validation.md) and
[0007](docs/decisions/0007-interface-translations.md).

### Add a message command

Follow "To add a command" in [note 0006](docs/decisions/0006-protocol-and-players-view.md).

### Record a decision

Add `docs/decisions/NNNN-title.md` with context, decision and consequences, and a line in
[the index](docs/decisions/README.md).

## Never commit

The repository is public. Never commit real maps, third-party images, text from D&D manuals,
databases, passwords or tokens. This includes `.env` files and data folders. CI scans the history
for secrets.

## Issues and pull requests

- Each phase of the specification has a milestone. Issues are opened only for authorized phases.
- One issue is one task for one small pull request, with acceptance criteria and dependencies. It
  has a milestone, an area label and a tier label.
- A pull request names the phase and the criterion, and closes its issue with `Closes #N`.
- It stays a draft until it is ready for review. It is merged after a positive review and green CI.

The details are in [AGENTS.md](AGENTS.md#issues-and-pull-requests).

## License

Lucerna is licensed under [AGPL-3.0](LICENSE). By contributing, you agree that your contribution is
under the same license.
