# 0031: Light and fog on the players' screen

## Context

The server decides what the players receive (notes 0027 and 0030), but the image of the map, the walls and the lights arrive
whole. So the players' screen must cover what is not seen, in every frame, and be read on a TV from a distance.

## Decision

**Nothing is drawn and covered afterwards.** The tiles of the image read the light, the sight and the explored cells while they
are drawn, as note 0025 foresaw, and so does the grid. `map-shade.ts` has the code that both share, and the GM's map uses it too, without
the fog. `MapModel.fog` arrives with the map in the same `update`, so the next map waits together with its fog. Each channel
says that something **can** be seen: a texture that the browser emptied shows black.

| Texture | Content                                                                                          | Drawn again when                 |
| ------- | ------------------------------------------------------------------------------------------------ | -------------------------------- |
| Light   | As on the GM's map                                                                               | Light, doors, camera             |
| Sight   | Views at full intensity in red, dimmed ones in green: half for sight alone, whole for darkvision | A character moves, doors, camera |
| Cells   | One pixel for each: explored in red, not covered in green                                        | The masks change                 |

**Looks.** Each place is as the first of these says:

| Place                                              | Brightness                                                              |
| -------------------------------------------------- | ----------------------------------------------------------------------- |
| Covered                                            | Black                                                                   |
| Seen                                               | 1 in bright light and 0.7 in dim light, with the colors of the GM's map |
| Seen only through darkvision, in the dark          | 0.6, in gray                                                            |
| Seen only by the others, with `active_highlighted` | Half of the above                                                       |
| Explored                                           | About 0.24, almost without color and blue                               |
| Everything else                                    | Black, as the page around the map                                       |

Explored places never go below 0.15 of their own brightness, or those of a very dark map could not be told from black.
Explored is blue because on a dark floor its brightness alone is too close to the dimmed gray of darkvision. In the mode `everything` darkness is
the shade of the GM's map.

**Borders.** Those of light and sight are smooth within one pixel of the screen. The cells fade only inwards, so nothing appears
beyond an explored cell, and a covered one is black up to its border.

**`players-sight.ts`** computes the areas with the engine. A view from the server is whole, so it compares by value and keeps what did not
change: a step computes one look, a door everything.

**Moving.** The sight does not follow a sliding token: it changes when the token arrives, after 200 ms. On its way the token can cross walls, and would show
rooms that the server never counted as seen. The explored places and the monsters met there wait too. Each view waits on its own, so with a
key held down the sight stays 200 ms behind, and does not wait for the end.

Only a walk can wait. If anything else changed since the last view, such as a door, a light, the mode or the cover, the fog has another `basis` and is
drawn at once, because what was seen before may be no longer allowed.

**Tokens** are above the fog and whole. They fade in and out in 250 ms. One that disappears together with another `basis` goes at once. The character whose turn it is has a wide golden ring, in
every mode.

## Measures

8000 × 6000 pixels at night, 500 wall segments, 10 lights, 5 characters, screen of 1920 × 1080. Chromium headless, 4 virtual cores, **no graphics card**, built server.

| From the message of the server to the first frame passed to WebGL, waiting for the frame included | Median  | p95     | Max     |
| ------------------------------------------------------------------------------------------------- | ------- | ------- | ------- |
| A character moves                                                                                 | 5.8 ms  | 13.8 ms | 16.3 ms |
| A door opens or closes                                                                            | 14.4 ms | 23.2 ms | 26.0 ms |

The processor in the place of the graphics card then needs 37 ms for a frame, and up to 170 ms for one with a new sight. Not measured with a graphics card. Nothing is drawn while
nothing changes.

About 225,000 pixels of screenshots were compared with `viewPoint` and the masks, on 4 maps and in 3 modes, without those within 1.5 pixels of a border. Four were wrong:
at most 5 levels of 255 where black was expected, beside a wall.

## Consequences

- Without characters on the scene shown, every mode but `everything` is black.
- `prepareObstacles` runs twice when a door changes, once for the light and once for the sight.
- The players see the half of a wall that faces them, as in note 0008.
- While a map loads the screen is black (note 0022): the newest view says nothing about what was there before.
- A view with fog takes one more texture as large as the canvas, with the memory of its smooth borders.
