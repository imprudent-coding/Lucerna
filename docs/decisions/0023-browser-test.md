# 0023: Browser test

## Context

The criterion of each phase is about two screens and a server together. The tests of the single parts do
not see a build that does not start, a map that is not drawn, or data lost with the process.

## Decision

**Tool.** `@playwright/test`, with Chromium only. Its version is exact, because each one works with its own
build of the browser. Installing the packages does not download the browser. `sharp`, already used by the
server, is also a development dependency of the root, to make the images and to read the screenshots.

**What runs.** The built server, as a process of its own, with an empty data folder and only the settings
of the test. It is stopped with `SIGKILL`, so that only what was already saved survives. The two screens are
two browser contexts, so the players' one has no login.

**Images.** The map comes from the generator of `packages/engine`, and is drawn with its grid after a border:
a grid in the wrong place is then seen. Each token has a picture of one vivid color.

**What is drawn.** The test looks in a screenshot for all the pixels with the color of a token. The box
around them must be in the right square within 2 pixels, and as large as the token. So a second copy, a wrong
grid or a wrong size fail, and the small differences of software rendering do not. The map is compared with
its image, both reduced.

**What the players receive.** Every answer and every message of the socket is kept, from before the page is
opened, and searched for the name of the hidden monster and for the ids of its creature, appearance, picture
and token. At the end the GM shows the monster, and the same search must find it.

**Waiting.** Always for something that can be seen, never for a time. What must be absent is checked
after a later change has arrived. A failed test is not tried again.

**In CI** it is a job of `ci.yml`, so it also runs before the preview and a release. Only if it fails, it keeps
screenshots, trace and server log for 7 days. They hold the setup code, the password and the link of a
server that lived only for the test, all of them random.

## Consequences

- Controls are found by role and English name: a changed text can need a change in `steps.ts`.
- Each phase adds its own file, with a server of its own, and makes longer only the steps it needs.
- Only Chromium is tested, without a graphics card.
