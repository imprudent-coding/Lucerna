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

**Addresses.** Each page is a real HTML file: `/Lucerna/`, `/Lucerna/map/` and `/Lucerna/demo/`. All
load the same `main.tsx`, and an attribute of `#root` names the page. Any static host answers a direct
address or a reload without rewrites, and the browser handles history, focus and scrolling, which
addresses after `#` would leave to our code.

**Map.** A map of the generator is drawn to a picture in the browser and passed to the map view as a
file, so there are no images to download. No page of the preview calls a server.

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
- Screens that need a server will need a simulated one in the browser. That is not decided here.
