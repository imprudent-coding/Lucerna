# Technical decisions

One note for each relevant choice: context, decision, consequences.

- [0001: Monorepo and tooling](0001-monorepo-and-tooling.md): workspaces, TypeScript, import
  boundaries and CI.
- [0002: Validation of scene files](0002-scene-file-validation.md): how a `vtt-scene` file is read,
  checked and rescaled.
- [0003: Geometry and map generator](0003-geometry-and-map-generator.md): tolerances, openings in
  walls and test maps.
- [0004: Entity schemas](0004-entity-schemas.md): stored entities and what only the GM may see.
- [0005: Light and vision](0005-light-and-vision.md): how lit and visible areas are computed.
- [0006: Protocol, permissions and the players' view](0006-protocol-and-players-view.md): messages,
  roles and what reaches the players' screen.
- [0007: Interface translations](0007-interface-translations.md): English and Italian, and the
  checks on them.
- [0008: Map rendering](0008-map-rendering.md): drawing the map, light and sight with PixiJS.
- [0009: Server foundation](0009-server-foundation.md): HTTP, WebSocket, database and backups.
- [0010: Docker image](0010-docker-image.md): the container, its data and its limits.
- [0011: Map view](0011-map-view.md): image, grid, tokens and camera, for both screens.
- [0012: Storage of users and campaigns](0012-storage.md): tables, entities as JSON, revisions and
  ownership.
- [0013: Table logic](0013-table-logic.md): how a command changes the state, new ids, and the files
  that the players' screen can load.
- [0014: Public preview](0014-public-preview.md): its entry, addresses and publication on GitHub Pages.
- [0015: Accounts](0015-accounts.md): passwords, sessions, limits on attempts, proxies and how to add a
  route.
- [0016: Application shell](0016-application-shell.md): the interface to the backend, addresses, and how
  to add a tool or a panel.
- [0017: Images](0017-images.md): library, limits, formats, cleaning and who can open an image.
- [0018: Synchronization](0018-synchronization.md): order of the messages, recovery and limits of the
  running tables.
- [0019: Link of the players' screen](0019-players-link.md): its key, how it opens the socket and the images,
  and its limits.
- [0020: Scale and grid](0020-scale-and-grid.md): how the grid of a map is found, and when none is proposed.
- [0021: Creatures and their pictures](0021-creatures.md): size, initials, first visibility and placing of the
  tokens.
- [0022: Players' screen](0022-players-screen.md): how a map replaces another, what the screen writes, and
  its memory over hours.
- [0023: Browser test](0023-browser-test.md): both screens on the built server, and how the drawing is
  checked.
- [0024: Scene editing](0024-scene-editing.md): the command of the editor, its helpers, undo, and what an import
  must do.
- [0025: Light on the GM's map](0025-light-on-the-gm-map.md): how the map view draws it, what is computed
  again, and what sight will add.
- [0026: Editor of the map](0026-map-editor.md): the editing mode, how another tool joins it, edits before their
  answer, and the use without a mouse.
- [0027: Contracts for vision, combat and staging](0027-vision-and-combat-contracts.md): commands that can be repeated,
  durations, undo in play, fog, and what each mode sends to the players.
- [0028: Measuring](0028-measuring.md): how squares are counted from wide tokens, on the diagonal and over
  several legs.
- [0030: Vision of the players](0030-vision-of-the-players.md): when a token is in sight, the places explored, the
  frozen screen and the fog on another image.
- [0031: Light and fog on the players' screen](0031-light-and-fog-on-the-players-screen.md): how no frame shows what is not allowed, the
  looks of what is seen and explored, and when the sight follows a token.
- [0032: Combat panel](0032-combat-panel.md): where another task adds to it, a moved turn, the news kept by the
  window, and the turn order of the players beside the map.
- [0033: Vision and fog for the GM](0033-vision-and-fog-for-the-gm.md): how the GM sees the players' screen, the frozen
  picture, the warnings, and how the fog is painted before the answer.
