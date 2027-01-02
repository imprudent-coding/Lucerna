# 0023: Browser test

## Context

The criterion of each phase is about two screens and a server together. The tests of the single parts do
not see a build that does not start, a map that is not drawn, or data lost with the process.

## Decision

**Tool.** `@playwright/test`, with Chromium only. Its version is exact, because each one works with its own
build of the browser. Installing the packages does not download the browser. `sharp`, already used by the
server, is also a development dependency of the root, to make the images and to read the screenshots.

**What runs.** The built server, as a process of its own, with an empty data folder and only the settings
of the test. It is stopped with `SIGKILL` as soon as the players are told of a move, so that only what was saved before
telling them survives. The two screens are
two browser contexts, so the players' one has no login.

**Images.** The map comes from the generator of `packages/engine`, and is drawn with its grid after a border:
a grid in the wrong place is then seen. Each token has a picture of one vivid color.

**What is drawn.** The test looks in a screenshot for all the pixels with the color of a token. The box
around them must be in the right square within 2 pixels, and as large as the token. So a second copy, a wrong
grid or a wrong size fail, and the small differences of software rendering do not. The map is compared with
its image, both reduced, and must be different from another generated map.

**What the players receive.** Every answer and every message of the socket is kept, from before the page is
opened, and searched for the name of the hidden monster and for the ids of its creature, appearance, picture
and token. An id made for it would escape the search, so every view must also hold exactly the creatures and the
tokens that the players can see. At the end the GM shows the monster, and the same search must find its name,
picture, creature and token.

**Walls and light (phase 3).** The GM traces a generated house and cave with the tools of the editor. After each change the test
keeps a picture of the map, with nothing selected. Undo must give the same pictures back, and redo again, **pixel by pixel**:
the drawing is done by the processor, always in the same way, and only 2 levels of 255 are allowed for the rounding of light computed again. So must a door closed again, a scale put right and a loaded page. The light
is measured as the mean brightness of an area, in the next room and where it must not arrive. The line of a wall has to
be on every wall of the drawing, before and after the scale changes.

The players' screen is open from before the first wall. Every change gives one view, and putting, undoing or redoing the secret door gives none.
No id of an element of the GM may arrive, and no opening in that place until the GM reveals it. Then the same search must find it.

**Errors.** An exception or an error in the console of a page fails the test. Only while the server is stopped,
those of the network are allowed.

**Waiting.** Always for something that can be seen, never for a time. What must be absent is checked
after a later change has arrived. A failed test is not tried again.

**The development page.** `dev.spec.ts` opens `/?sample` on the server of Vite, as `pnpm dev` does: its code is not the one of the build.

**In CI** it is a job of `ci.yml`, so it also runs before the preview and a release. Only if it fails, it keeps
screenshots, trace and server log for 7 days. They hold the setup code, the password and the link of a
server that lived only for the test, all of them random.

## Consequences

- Controls are found by role and English name: a changed text can need a change in `steps.ts`.
- Each phase adds its own file, with a server of its own, and makes longer only the steps it needs.
- Only Chromium is tested, without a graphics card.
