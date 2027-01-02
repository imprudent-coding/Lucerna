# Plan for the first version, phases 2 to 5

Requirements in addition to `docs/SPEC.md`. Issues are opened only when their
phase starts. Phases follow one another without waiting for approval. Phase 6 is not authorized.
At most three agents work at once, reviewers included.

## Moving from one phase to the next

A phase is complete when:

1. All its issues are closed and CI is green on `main`.
2. A fresh tier A agent, starting from a clean clone and an empty data folder, verifies the "Done
   when" criterion in a real browser with both screens, and tries to break it. Blocking defects are
   fixed before going on.
3. The full browser test covers the new behavior and everything from the earlier phases.
4. The public preview is updated and working.

Then a short message is posted (what was added, evidence, known defects, tokens used) and the
milestone is closed. If a criterion cannot be met, the milestone stays open, with the reason, and only
independent work continues.

Stop and ask only if: the specification is ambiguous about something visible and a wrong choice would
be costly to undo; a technology, an external service or a cost needs to change; a secret or a permission
is missing; a defect that exposes hidden information to the players cannot be fixed. Otherwise choose the
simplest option consistent with the specification, record it in `docs/decisions/` and list it in the
phase message.

## Public preview

GitHub Pages serves static files only, so the preview runs the real interface with a simulated backend
inside the browser.

- One interface stands between the screens and the backend. The real implementation talks to the
  server; the preview implementation lives in the browser.
- The logic that applies a command to the state, and the players' view, is pure shared code used by the
  server and the preview. Rules are not written twice.
- The preview opens on a sample campaign with generated maps and tokens. The GM screen and the players'
  screen can be open in two tabs of one browser and stay synchronized.
- It has no accounts and sends nothing anywhere. A map chosen by the visitor stays in their browser. A
  small notice says that this is a preview and that data is not saved.
- The preview code is never part of the server build. A test checks it.
- It works under the `/Lucerna/` path, including links, direct addresses and reloads.
- A workflow publishes it from `main` after green CI, with the minimum permissions.
- A first version is published as soon as the map rendering is done, even if it only shows a map with
  tokens and the light demo. The README has its address.

## Phase 2: basic table

Done when the GM moves a token, the players' screen updates, and everything survives a restart.

Walls, light and vision are not part of it: until phase 4 the players' screen shows the whole map without
fog, and the interface does not offer vision modes. Hidden tokens stay hidden.

### Accounts

- The setup code comes from the container configuration and works only while no administrator exists.
- Passwords use a memory-hard hash. Login attempts are limited, and errors do not reveal whether a name
  exists.
- Session cookies are `HttpOnly`, `SameSite` and, over HTTPS, `Secure`. Disabling an account or changing
  its password ends its sessions and open sockets.
- The server works behind a reverse proxy with HTTPS. Forwarded headers are trusted only from configured
  proxies.
- A GM can reach only their own campaigns, tested on every route and command.

### Images

- PNG, JPEG and WebP, recognized by content and not by name. SVG is refused. Limits on file size and on
  decoded pixels, with clear errors.
- What is served is decoded and encoded again, without metadata such as location. Typical maps are
  6600×4000 pixels: they must work on graphics cards with smaller texture limits.
- An image address is not enough to open a file. The players' screen can load only the scene shown to it
  and the active appearances of visible tokens, never the next map or a hidden token.

### Map and grid

- Suggested grid, a rectangle over a known area such as 3×3 squares, or a known measurement. Maps without
  a drawn grid are as easy as the others.
- A size such as `33x20` in the file name is the first suggestion, when it fits the proportions of the
  image.
- Correcting the scale never moves anything relative to the drawing.
- From choosing the image to a token on a correctly scaled map takes under two minutes for a new user.

### Synchronization

- The server is the only source of truth. It checks, saves, then notifies. A refused command leaves both
  screens as they were.
- After a lost connection or a server restart, both screens recover without reloading the page.
- Two GM windows open on the same campaign stay consistent.

### Interface

- GM screen: the map fills the window, tools on the left, one panel on the right that can be closed.
  Common actions take one or two clicks. The right panel leaves room for the combat tools of phase 4.
- Players' screen: no controls, readable from a distance on a TV, nothing that reveals GM information.
- The dark, warm style of the demo page. Every action on the map has a keyboard alternative.
- The new rendering does not repeat two defects of the demo: a drag cancelled when arrow keys move
  another token, and coordinates beyond the last column and row.

## Phase 3: walls and light

Done when opening a door lets light through and changing the scale does not misalign the walls.

- Wall editor as in the specification: segment pen with snapping, room tool, doors, secret doors and
  windows inserted with one click on a wall, undo and redo for every operation.
- Moving a shared corner moves the walls joined there. Selecting, splitting and deleting are direct, on
  one or several elements.
- Light sources with radius and color, indoor zones, ambient light. The GM sees the effect while editing.
- The GM opens and closes doors during play with one click on the map.
- The GM can always tell walls, doors, secret doors and windows apart, not by color alone.
- A map with 500 wall segments stays fluid to edit.
- Zones that cross themselves are refused or drawn correctly.

## Phase 4: vision and staging

Done when a whole combat is run without external tools, passing the turn changes the view, and changing
map never shows the scene being prepared.

- All vision modes, darkvision, explored areas and manual fog. The players' screen receives only what the
  chosen mode allows: a hidden enemy outside the view never reaches it, not even as data.
- The map image still reaches the players' screen whole, as the specification accepts.
- Curtain with tips and illustration, and preloading of the next map. A slow connection is tested too.
- Combat panel: initiative, hit points, conditions, markers, quick cards, turn order on the players'
  screen.
- Measuring tool.
- Rules follow the 2014 edition. Reminder texts are written from scratch or from the SRD 5.1 under its
  Creative Commons license, with the required attribution. Manuals are never copied.
- A complete combat is tested with 5 characters and 8 monsters, from the first initiative roll to the last
  enemy, including damage to several creatures, a character at 0 hit points, an expired condition, a
  hidden creature and a change of appearance.

## Phase 5: import

Done when a file made in a Claude chat becomes a playable map without editing the file by hand.

- Import of `vtt-scene` files in the editor, with preview, clear errors in both languages and guided
  review of elements with confidence below 0.8.
- The import tolerance of the specification applies. Harmless extra fields are ignored with a warning
  instead of refusing the whole file. A file made for a smaller copy of the image is rescaled.
- Importing on a scene that already has walls asks whether to replace or add, and can be undone.
- The skill in `skills/map-import` is usable in a normal Claude chat by someone who does not know the
  project: short instructions, the file format, and a validation script that needs only Python with common
  libraries and runs without the repository.
- The skill reads the grid from the file name or finds it, brightens dark maps, works in grid squares on
  enlarged sections with the grid drawn over them, snaps building walls to the grid, traces rock outlines
  separately with lower confidence, draws the result over the map, compares and corrects, then validates.
- The script also draws the overlay image, and reports lights on walls, openings off walls and points
  outside the image.
- CI builds the skill as a single file that can be uploaded to Claude, and attaches it to the workflow run.
- Tests use generated maps of different kinds, including one without a grid and one cave. The
  test with a real map is done outside the repository, and that map must never enter it.

## Final report

What works and how to try it from an empty data folder; each criterion with its evidence; the preview
address and screenshots of both screens with generated maps; a checklist for the final test; known
defects by severity; choices made without asking; tasks, attempts and tokens per phase; proposed changes to
the specification and tasks for phase 6, without opening issues. A version tag is proposed, not created.
