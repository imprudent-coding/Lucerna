# 0014: Public preview

## Context

The preview shows the finished parts of the interface on GitHub Pages, which serves only static files,
under `/Lucerna/`. Its code must not reach the server build.

## Decision

**Entry.** `apps/web/vite.preview.config.ts` builds `apps/web/src/preview` into `apps/web/dist-preview`,
with the base path `/Lucerna/`. The preview imports the components of the application, never the other
way round. `apps/web/test/preview-build.test.ts` builds both and fails if a file of the preview is among
the modules of the application, even behind `import()`. `dev:preview` and `build:preview` are the
scripts of `@lucerna/web`.

**Addresses.** `/Lucerna/` and `/Lucerna/demo/` are real HTML files. Both load the same `main.tsx`, and an
attribute of `#root` names the page. Any static host answers a direct address or a reload without rewrites.
The two screens have the addresses of the application, after the `#` (note 0016): `/Lucerna/#/campaigns/sample` and
`/Lucerna/#/players/<key>`. Every other one shows the start page, so nothing of the accounts can be reached.

**Screens.** They are those of the application, with another `Backend`. The only change for the preview is that
`GmPage` can have other controls in the place of the menu of the account. `texts.ts` replaces the few texts that
speak of a server.

**Who has the campaign.** The first GM screen of the browser, in the memory of its page. It uses `memory-backend.ts`, so the
rules are those of `packages/table`. It holds a Web Lock, which the browser gives back when the page closes, even after a crash.

- **Other GM screens** have a copy of everything and ask the first one for each change. When it closes, the lock
  goes to one of them, which goes on with its copy. What was asked and not answered is `connection_lost`. A screen that only
  took the place of the other would be simpler, but what is done in the old tab would be lost.
- **The players' screen** has its own `BroadcastChannel`, where only the players' view and the images that it names
  pass. It never opens the channel of the GM screens. Alone, it waits and links the GM screen. When the GM screen closes it keeps
  the last image and says that the connection is lost, then follows the next one.
- A `SharedWorker` would survive as long as any tab, but it is not in every browser of phones, and a page of the players would keep
  alive what it must not have.

**What is forgotten.** The campaign lasts while a GM screen is open, also when its page goes back to the start
page. Reloading or closing the last one starts the sample again, as does "Start again". Nothing is written on the disk: with
IndexedDB, maps of the visitor would stay there after a crash, and the notice would be wrong.

**Images.** The maps and the pictures of the sample are drawn in the browser, so there are no images to download.
Their ids have a hash of the picture: a players' screen left open keeps the images that it knows, and must get those of a new version. An image
of the visitor is copied in memory and has the limits of the server. The picture of a token is made smaller. A map is not
encoded again: nobody else receives it, so its metadata does no harm.

**Publication.** `.github/workflows/preview.yml` runs on each push to `main`. It calls `ci.yml`, as the
release does, and publishes after all its jobs succeed. So `ci.yml` no longer starts by itself on
`main`, and the checks run once. `workflow_run` would also avoid a second run, but it must be told which
commit, branch and event to trust. Only the publishing job can write to Pages, and it runs no code of
the repository. It skips a commit that is no longer the last of `main`, so a slow run cannot put an old
version back.

## Consequences

- The owner sets the source of GitHub Pages to "GitHub Actions" once. Until then the publishing job
  fails and says so, and the run on `main` is red even if its checks are green.
- If the checks of the last commit fail, the preview stays at the last published version.
- The texts of the preview are in the shared translation files, so they are in the server build too.
  Its code is not.
- The chosen language is kept in the browser. Nothing else is.
- The two screens must be in the same browser, and not in a private window beside a normal one.
- The names of the sample are written in the language of the visitor when it starts. They do not change with the language.
- An animated image is accepted and still, while the server refuses it.
- The inn and the cave are parts of generated maps, with the walls, doors, windows and zones of the generator. Their lights are
  chosen by hand, near the doors. The light is not painted in the images, or it would stay where a wall or a switch takes it away.
  The clearing has neither a grid nor walls, to try the scale and the editor.
