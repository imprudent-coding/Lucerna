# Lucerna: specification

Version of 1 January 2027.

## Goal and decisions

Lucerna is a self-hosted virtual tabletop for D&D that takes the GM from any image to a playable map in minutes, with light and vision computed from the walls. When features compete, this criterion wins.

| Topic | Decision |
| --- | --- |
| Starting point | Built from scratch |
| Screens | One for the GM, one shared by the players |
| Who moves tokens | The GM only; players later |
| Rules | D&D 5e, 2014 edition |
| Maps | Images found by the GM, uploaded to the server |
| Wall detection | In a Claude chat on a subscription, with no paid API |
| Code | Public GitHub repository, with no game content |
| Deployment | Docker container on a personal server |
| Language | Code and documentation in English; user interface in English and Italian |
| License | AGPL-3.0 |

## Features

The first version covers a full session run by the GM. Everything else is added without changing the foundations.

| Area | First version | Later |
| --- | --- | --- |
| Maps | Upload, guided scale and grid, layers | Linked floors, roofs that fade on entry |
| Walls | Editor, doors, windows, file from the Claude chat | Universal VTT import |
| Light | Sources, day and night, indoor zones, daylight through windows | Torches that burn out |
| Vision | Party, active character, everything visible | One screen per player |
| Tokens | Position, size, vision, multiple appearances, status markers, link to a character or monster | Movement from a phone |
| Combat | Initiative, hit points, conditions, quick cards | Spell areas and effects |
| Staging | Curtain with tips, frozen image | Music and weather |
| Tools | Measuring, manual fog, undo | Dice, drawing, notes |
| Campaigns | Creation, saved maps and tokens | Copy between campaigns, export |

Out of scope: video calls, marketplace, full character sheets, user scripts.

## Languages

The interface supports English and Italian, and only these two.

- The language follows the browser on first visit, with English as the fallback. Each account can change it in the settings.
- The GM chooses the language of the players' screen separately, because that screen has no account.
- Every interface text, including errors, notifications and accessibility labels, lives in translation files. None is hard-coded.
- Built-in content, such as condition names and reminders, exists in both languages.
- Content written by users, such as names, notes, tips and quick cards, is never translated.
- Dates, numbers and plurals follow the chosen language.
- Distances are stored in squares. Each campaign shows them in metres (1.5 per square) or feet (5 per square). The default follows the language: metres for Italian, feet for English.

### Glossary

Use these terms consistently in the code and in the two interfaces.

| Code and English interface | Italian interface |
| --- | --- |
| GM | Master |
| Token | Pedina |
| Appearance | Aspetto |
| Scene | Scena |
| Curtain | Sipario |
| Quick card | Scheda rapida |
| Darkvision | Scurovisione |
| Bright light, dim light, darkness | Luce piena, penombra, buio |
| Hit points, armor class | Punti ferita, classe armatura |
| Blinded, charmed, deafened | Accecato, affascinato, assordato |
| Frightened, grappled, incapacitated | Spaventato, afferrato, incapacitato |
| Invisible, paralyzed, petrified | Invisibile, paralizzato, pietrificato |
| Poisoned, prone, restrained | Avvelenato, prono, trattenuto |
| Stunned, unconscious | Stordito, privo di sensi |
| Exhaustion | Indebolimento |
| Down, stable, dead | A terra, stabile, morto |
| Concentration | Concentrazione |

## GM workflows

### Preparing a map

1. The GM drags an image into the campaign.
2. The program suggests the grid. If it is wrong, the GM draws a rectangle over a known area, such as 3×3 squares, or enters a known measurement.
3. The GM adds walls by hand or drops in the file produced by the Claude chat.
4. The GM checks the uncertain elements, highlighted in the editor, and corrects them.
5. The GM places lights, indoor zones and tokens.

Walls, lights and zones are anchored to image pixels: correcting the scale does not move them relative to the drawing.

### Drawing walls

- Segment pen, snapping to the grid, corners and existing walls
- Room tool: one drag creates four walls
- One click on a wall inserts a door or a window
- Undo and redo for every operation

### Changing map during play

1. The GM opens and prepares the next map while the players still see the current one.
2. The GM lowers the curtain: the players' screen shows an illustration and rotating tips while the new map loads.
3. The GM raises the curtain when ready.

Tips can be general, per campaign or per map. The GM writes them.

## GM panel

Combat is run from a panel beside the map.

### Initiative

- The GM enters the players' results and lets the program roll for the monsters.
- The order can be changed by dragging, even after combat has started.
- "Next turn" updates the round counter, the highlighted token and the view on the players' screen.

### Hit points and conditions

- Damage and healing are applied by typing `-8` or `+5`, on one or several creatures at once.
- Temporary hit points are spent first. At zero, characters move to death saving throws.
- Conditions can have a duration in rounds, with an alert when they expire.
- Monsters of the same type come from one template, but each has its own hit points.
- Every change can be undone.

### Status markers

Conditions appear as icons on the token and in the initiative list. The GM assigns them with one click on the token and one on the icon, or by typing the first letters, on one or several creatures at once.

| Group | Markers |
| --- | --- |
| 5e conditions (2014) | Blinded, charmed, deafened, frightened, grappled, incapacitated, invisible, paralyzed, petrified, poisoned, prone, restrained, stunned, unconscious |
| With levels | Exhaustion, 1 to 6, with the number on the icon |
| Vital state | Down (0 hit points) with death saving throws, stable, dead |
| Others | Concentration, custom markers with a name and color |

- At 0 hit points the program sets the state by itself: a character becomes down, unconscious and prone; a monster becomes dead. The GM can correct it.
- A creature that is paralyzed, petrified, stunned or unconscious is also incapacitated.
- A creature that is blinded, unconscious or dead does not contribute to the view on the players' screen.
- A prone, down or dead creature also has a modified token, so it can be recognized from a distance.
- With more than four icons, the token shows the most serious ones and a counter.
- Each marker can be visible to everyone or to the GM only. Hovering over the icon shows the GM a reminder of its effect.
- A condition visible to the GM only still has its effect on the view. The interface warns the GM when adding one that changes what the players see.

### Token appearances

Each character or monster can have several images, called appearances, without becoming a different token. An eladrin, for example, can have one per season.

- The GM uploads as many images as needed, names each one and picks the default.
- The appearance is changed from the token menu, with thumbnails, or with a shortcut that moves to the next one.
- Position, hit points, conditions, initiative and vision do not change. On the players' screen the image cross-fades.
- The active appearance belongs to the creature, so it stays the same when the map changes.
- An appearance can have its own size, useful for transformations and enlargement.
- Monsters from the same template can have different appearances, so they can be told apart at a glance.
- The players' screen receives only the active image, never the list of the others.

### Quick cards

Each character or monster has a list of abilities with a name, short text, remaining uses, recovery type (short or long rest) and an optional link. On its turn they appear beside the initiative list; at any other time they can be searched. The GM writes the texts, and they stay on the server.

### What the players see

The shared screen shows the turn order without hidden creatures. A monster without a token on the scene shown counts as hidden, in the turn order too. During the turn of a hidden creature, the players keep seeing the previous visible turn. The screen never shows enemy hit points, at most a state such as "wounded" if the GM enables it. Quick cards stay private.

The players' screen has no controls. By default it fits the whole map. The GM can send an area of the map to it and go back to the whole map. The GM's own zoom and pan never move it.

## Light and vision

A point is visible to a character if no wall blocks the line of sight and the point is either lit or within the character's darkvision.

### Lighting

- Every point is in bright light, dim light or darkness. Where sources overlap, the brightest wins.
- A source has a bright radius and an additional dim radius. The default torch has 4 squares plus 4.
- Light stops at walls and closed doors. Zones do not stop it.
- Outdoors, the ambient light of the map applies: day, twilight or night.
- An indoor zone has a roof: it starts from darkness, and ambient light enters only through its openings.
- Ambient light enters from the windows and open doors that have an indoor zone on one side and the outside on the other, half a square away. By day it gives 4 squares of bright light and 4 more of dim light, at twilight 4 of dim light, at night nothing. It lights only the indoor side, has no color, and stops at obstacles like any other light.

### Obstacles

| Element | Blocks movement | Blocks sight and light |
| --- | --- | --- |
| Wall | Yes | Yes |
| Closed door | Yes | Yes |
| Open door | No | No |
| Secret door | Yes | Yes, and looks like a wall to the players |
| Window | Yes | No |

A secret door does not open: the GM reveals it by turning it into an ordinary door.

The GM can always move a token through an obstacle.

### Darkvision

Within its range, measured in squares, darkness counts as dim light and dim light as bright light. Dark areas seen this way are rendered in gray.

### Players' screen modes

| Mode | What it shows |
| --- | --- |
| Everything | The whole map, without fog |
| Party | The union of what the characters see |
| Active character only | What the character taking the turn sees |
| Active character highlighted (default) | The active character's view at full intensity, the rest of the party's dimmed |
| Frozen | The last image, while the GM works |

The GM changes mode with one click. The party view is used during an enemy's turn. Explored areas that are no longer visible stay darkened and do not show enemy tokens. A character's own token is always visible, even in total darkness.

## Spell effects

Effects come after the first version, but the data model includes them from the start. Each effect has a shape, a position, a duration and, if needed, a creature it is attached to.

| Level | Example | How it is done |
| --- | --- | --- |
| Area | Cone, circle, line or cube on the grid | Colored shape, with the creatures involved highlighted |
| Animation | Fire, ice, lightning | Particles and shaders, or transparent videos uploaded by the GM |
| Light | Flash of a fireball, Light spell | Temporary source in the light engine |
| Visibility | Fog cloud, Darkness | Area that blocks or changes sight |

Effects never apply damage by themselves: they help to see who is involved, then the GM decides. A setting reduces animations and flashes.

Original effects made for Lucerna live in the repository under `packages/effects`, with the same license as the code: one folder per effect, with shaders or particles, parameters and a preview. Effects by other authors are only uploaded to the server.

## Architecture

A single container serves both screens and keeps everything in one volume, so a backup is a copy of one folder, safe only when made with the server stopped.

```mermaid
flowchart TB
  chat["Claude chat with skill"] -->|scene file| gm["GM screen"]
  gm <-->|commands and state| srv
  srv -->|filtered view| players["Players' screen"]
  gh["GitHub: code and Docker image"] -->|deploy| srv
  subgraph srv["Docker container on a personal server"]
    api["Accounts and API"]
    sync["Synchronization"]
    vis["Vision engine"]
  end
  srv <--> vol[("Data volume: SQLite, maps, tokens, music")]
```

The server is the single source of truth: it receives the GM's commands, checks permissions, saves and notifies the screens. It never sends hidden tokens, secret doors or GM notes to the players' screen; a secret door is sent as an ordinary wall. The map image is sent whole and covered in the browser. This is acceptable with one shared screen and must be reviewed when players connect from their own devices.

### Technology

| Part | Choice | Reason |
| --- | --- | --- |
| Language | TypeScript everywhere | Schemas and vision engine shared by browser and server |
| Map | PixiJS (WebGL) | Light, masks, particles and effects computed on the graphics card |
| Interface | React | Large ecosystem, well known to agents |
| Server | Node.js with WebSocket | Immediate updates between the two screens |
| Data | SQLite and files on disk | No extra service to manage |

The graphics library stays isolated behind a rendering module: rules, data and vision engine know nothing about it. It can be replaced, or joined by 3D, without rewriting the rest. New effects, markers and tools are added to a registry, without changing core code.

### Accounts and access

| Role | Can do | When |
| --- | --- | --- |
| Administrator | Create and disable accounts, assign roles, plus everything a GM can do | First version |
| GM | Manage their own campaigns and run sessions | First version |
| Player | Move the tokens assigned to them | Later |
| Players' screen | View only, through a revocable link | First version |

The first start asks to create the administrator, protected by a code set in the container configuration. There is no open registration. Permissions are always checked on the server, never only in the interface.

The link of the players' screen belongs to the campaign. It stays the same across sessions and maps until the GM revokes or regenerates it.

## Data and import file

There are few main entities, and the scene is at the center.

| Entity | Contains |
| --- | --- |
| User | Name, password hash, role, language |
| Campaign | Owner, scenes, characters and monster templates, tips, distance unit, link of the players' screen |
| Creature | Character or single monster: hit points, AC, speed, vision, conditions, abilities, appearances and active appearance |
| Scene | Image, grid, ambient light, walls, openings, lights, zones, effects, tokens |
| Token | Linked creature, scene, position, size, users who control it |
| Session | Scene shown, vision mode, initiative, turn, curtain, framing and language of the players' screen |
| Exploration | Areas already seen in each scene |

Hit points belong to the creature, not to the token: a wounded character stays wounded when the map changes.

The "users who control it" field exists from day one, even if empty, so that player movement can be opened up without a data migration.

### File produced by the Claude chat

The file contains only geometry, not the image. Coordinates are in pixels of the analyzed image, whose size is recorded: if the original is larger, the program rescales everything. Light radii are in squares.

```json
{
  "format": "vtt-scene",
  "version": 1,
  "image": { "width": 2100, "height": 1400 },
  "grid": { "size": 70, "offsetX": 0, "offsetY": 0 },
  "walls": [
    { "id": "w1", "points": [[140, 140], [840, 140], [840, 630]], "confidence": 0.95 }
  ],
  "openings": [
    { "id": "o1", "from": [840, 350], "to": [840, 420], "type": "door", "state": "closed", "confidence": 0.7 }
  ],
  "lights": [
    { "id": "l1", "position": [490, 385], "bright": 4, "dim": 4, "color": "#ffb066", "confidence": 0.8 }
  ],
  "zones": [
    { "id": "z1", "type": "indoor", "polygon": [[140, 140], [840, 140], [840, 630], [140, 630]] }
  ]
}
```

Openings replace the stretch of wall they lie on. Their types are `door`, `secret_door` and `window`. Any element can have a `note` field, shown to the GM during review.

The import rejects invalid files, explaining the error, and flags elements with confidence below 0.8. A point up to 2 pixels outside the image does not make the file invalid: it is moved to the edge of the image and reported for review.

### Detection skill

The skill lives in the repository and contains instructions, the file schema and a validation script. In a chat, Claude finds the grid, identifies the elements, snaps the walls, redraws them over the map to check them, and returns the file.

### Result of the first test

A 33×20-square map, half building and half rock, was transcribed into 170 wall segments, 14 openings and 5 lights. The building walls match the drawing; the rock outlines are approximate and need checking.

Three rules follow from it:

- The skill reads the grid size from the file name, if present, before looking for it in the image.
- Dark maps are brightened before analysis; the final file still refers to the original.
- A light cannot sit on top of a wall: the validation script reports it.

## Work phases

Phases 0 and 1 set what everything else relies on, so the work in them runs in parallel only where it is independent. The first version is complete at the end of phase 5.

| Phase | Work | Done when |
| --- | --- | --- |
| 0. Trials | Wall detection on real maps; light and vision prototype | The corrections needed by the chat file are measured, and light stays smooth with 500 wall segments |
| 1. Foundations | Repository structure, data schemas, client-server messages, translations, CI, Docker | An empty container starts and the schemas are validated by tests |
| 2. Basic table | Accounts, campaigns, map upload and scaling, tokens with multiple appearances, two synchronized screens | The GM moves a token and the players' screen updates; everything survives a restart |
| 3. Walls and light | Wall editor, doors, sources, zones, ambient light | Opening a door lets light through; changing the scale does not misalign the walls |
| 4. Vision and staging | Darkvision, screen modes, exploration, curtain, GM panel | A whole combat is run without external tools; passing the turn changes the view; changing map never shows the scene being prepared |
| 5. Import | Chat skill, validation, review in the editor | A real map goes from the chat to the game without editing the file by hand |
| 6. Extensions | Universal VTT, dice, spell areas and effects, music, authentik login, active players | Each feature has its own issue and tests |

### Areas of responsibility

Areas are not fixed agents. An orchestrator assigns tasks to two implementation agents, a number that can change, and two agents never work in the same folder.

| Area | Responsibility | Folder |
| --- | --- | --- |
| Contracts | Data and message schemas | `packages/schema` |
| Geometry | Line of sight, light, vision; no dependency on the interface | `packages/engine` |
| Server | Accounts, permissions, storage, synchronization | `apps/server` |
| Interface | Editor, GM screen, players' screen, translations | `apps/web` |
| Import | Skill, validation script, format conversion | `skills/map-import` |
| Review | User-level tests, performance, security | Whole repository |

A schema change needs its own pull request, approved before the work that depends on it.

## Public preview

GitHub Pages shows the current interface without a server: a simulated backend runs in the browser, with a sample campaign and generated maps. The preview has no accounts and sends nothing anywhere.

## Repository and license

GitHub holds only the code: maps, tokens, music, database and passwords stay in the server volume.

- `.gitignore` excludes the data folder and `.env` files.
- Test maps are generated by a script, so they raise no rights issues.
- CI runs type checks, tests and build on every pull request. A version tag publishes the Docker image.
- Every pull request names the phase and the criterion it satisfies.

The license is AGPL-3.0: anyone who offers a modified version to others over a network must make its code available. The plain GPL does not cover this case. The interface includes a "Source code" link.

## Risks and open questions

The main risk is detection accuracy, which is why it is tested before the rest is written.

| Risk | Countermeasure |
| --- | --- |
| Inaccurate walls on caves and organic maps | Fast editor and guided review; detection is a help, never a requirement |
| Too many features at once | Nothing from phase 6 until the first version has been used in a real session |
| Agents getting in each other's way | Schemas fixed in phase 1 and one folder per agent |
| Very large, slow maps | Resizing on upload, performance test in CI |

To be decided:

- [ ] Size and resolution of the players' screen, and whether it is a touchscreen
- [ ] Square grid only, or hexagonal too; this specification assumes square
