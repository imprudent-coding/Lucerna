# 0025: Light on the GM's map

## Context

The GM must see the light of a scene while editing it, also during a drag, on the map view of note 0011.
Phase 4 adds what the characters see and the explored areas, for the players too. The demo draws light with a
texture of the map, one of the light and one of the sight, each as large as the canvas (note 0008).

## Decision

**Who computes.** `map/scene-light.ts` asks the engine for the areas, and the map view receives them in
`MapModel.light`, as plain data in the form of the demo. So the rules are only in the engine. `toGmMapModel`
puts the scene in the model as `litScene`, and `SceneMap` computes its light. An editor shows a change that is
not saved by giving a provisional scene to `toGmMapModel`, with the same objects for what did not change, which is faster.

**What is computed again.** `SceneLight` keeps the last result and compares values, as a change from the server
replaces the whole scene.

| Change                 | Obstacles | Lights                                                    |
| ---------------------- | --------- | --------------------------------------------------------- |
| A light                | No        | That one                                                  |
| A wall, a door         | Yes       | Those with a segment that appeared or went in their range |
| A zone, ambient light  | No        | None                                                      |
| Side of the squares    | 1.8 ms    | 2.9 ms                                                    | 5.8 ms | 10.5 ms |
| Anything else, a token | No        | None                                                      |

Nothing is computed while the light is off, or by day without zones, when everything is in bright light.

**Drawing.** The light texture is the one of note 0008, made by the same code, `pixi-light-layer.ts`. It follows
the camera and is as large as the canvas. The map itself needs no texture: each tile of the image reads the light
at its place on the screen while it is drawn, in one pass. Grid, shapes and tokens are drawn after it, so they keep
their colors. The light texture is drawn again only when the light, the camera or the size changes, and only the
areas that are new objects are passed to WebGL.

**Looks.** Darkness is a cold shade at 0.46 of the brightness, never black. Dim light is at 0.70 and a source
keeps a fifth of its color, here and in the demo. So for any color bright light leaves at least 0.80 of the
brightness and dim light at least 0.56, and the levels stay in order. With more color, a dim red light was darker
than darkness. The brightness follows the level without jumps, so the texture can have smooth borders.

**Zones** are cut into bands at every vertex and crossing (`even-odd.ts`), which follows the even-odd rule of the
engine also where a zone crosses itself.

**The switch** is an action of the toolbar, with the key I. `map/light-switch.ts` keeps it in `sessionStorage`, so it
is of one window and survives a reload.

**The players' screen** gets no light in phase 3, and its model has no scene. Its tiles are drawn by the same
shader with the light off, which gives the same pixels as before.

## Phase 4

- Sight and explored areas become a second texture beside the light, read by the same shader of the tiles. It
  already has the color of the image, needed for the gray of darkvision, so nothing is drawn twice.
- On the players' screen that shader must make black what is not seen, and the grid must be covered there too.
- The light must be in the model together with the map, as it is now, so that the next map waits with it.

## Measurements

Chromium headless, 4 virtual cores, **no graphics card**, development build, canvas of 1400 × 900 pixels, a
generated map with exactly 500 wall segments, 200 changes for each row. From the changed scene to the end of the
WebGL calls. What the software graphics do later is not counted, but it runs on the same processor and causes part
of the highest values: with 30 lights single changes took up to 44 ms.

| Change              | 10 lights, median | p95    | 30 lights, median | p95     |
| ------------------- | ----------------- | ------ | ----------------- | ------- |
| Light moved         | 0.9 ms            | 1.8 ms | 1.6 ms            | 2.9 ms  |
| Corner moved        | 3.7 ms            | 7.8 ms | 5.7 ms            | 10.7 ms |
| Door toggled        | 2.7 ms            | 4.4 ms | 4.1 ms            | 10.3 ms |
| Zone changed        | 0.5 ms            | 4.9 ms | 0.6 ms            | 3.0 ms  |
| Side of the squares | 1.8 ms            | 2.9 ms | 5.8 ms            | 10.5 ms |

About 200,000 pixels were compared with `lightLevelAt`, on 4 maps with a star-shaped zone added, every ambient
light and two zooms, without those within 2 pixels of a border between levels. All agreed except two, in the
middle of a wall that is also the border of a zone, where one of the samples of the pixel was left dark.

## Consequences

- By day a source changes nothing outdoors, so its color is not seen there.
- Each map view in use with light takes one more texture, with the memory of its smooth borders: about five
  times that of the canvas. It is given back when the light is off.
- The bands of a zone grow with its points and its crossings. A change of a zone takes 7 ms with 300 points, but
  over a second with 5000, and 140 ms with 200 sides that all cross each other. Refusing zones that cross
  themselves is left to the schema.
- How smooth it is with a graphics card has not been measured.
