# 0008: Map rendering

## Context

The engine returns what is lit and what each creature has in front of it as separate polygons (note
0005). Something must cross them for every pixel, and redraw while a token is dragged. The demo page
at `/demo` tries this on a generated map, with exactly 500 wall segments, 10 lights and 5 characters.

## Decision

**Interface.** `apps/web/src/rendering/map-renderer.ts` describes what to draw as plain data, in
pixels of the map: walls, doors, areas, light levels and tokens. It knows nothing of React, scenes or
rules, and the rest of the app knows nothing of PixiJS. Nothing is drawn until `draw` is called, so
there is no loop running on a still map. `createMapRenderer` loads PixiJS on demand, and the demo page
is loaded on demand too: the home page downloads neither.

**Masking.** One shader decides every pixel from three textures, each as large as the canvas:

| Texture | Content                                                                 | Drawn again when              |
| ------- | ----------------------------------------------------------------------- | ----------------------------- |
| Map     | Floor, walls, doors                                                     | Walls or doors change         |
| Light   | Level in the alpha channel (0, 0.5 or 1), color in the others           | Walls, doors or lights change |
| Sight   | Union of `sight` in the red channel, union of `darkvision` in the green | A creature moves or changes   |

- The ambient light fills the light texture, indoor zones erase it, then lights are added keeping the
  maximum of each channel: the brightest wins, in any order.
- In `darkvision`, darkness becomes dim and gray, and dim becomes bright. Elsewhere in `sight`, only
  what is lit appears. Everything else is black.
- Because the two unions are enough to decide, the party view costs the same as that of one creature.

Masks of PixiJS, one for each pair of light and creature, would need many more passes.

**Triangles.** Every area of the engine is seen whole from its center, so it is split into triangles
around it. This is exact, and avoids the generic triangulation of PixiJS for polygons with hundreds of
vertices that change at every frame.

**Tokens** are drawn whole, above the fog, if `viewPoint` says that their center is visible. So a
character's own token always appears, even blinded or in the dark.

**Demo.** Pure functions in `demo/world.ts` return a new world and keep the parts that did not change,
so comparing objects tells what to draw again. During a drag React is not involved: the page receives
the new position at the end.

## Measurements

`pnpm --filter @lucerna/web measure:demo`, production build, seed 1, party view at night, all 5
characters with darkvision, one token dragged over the whole map for 20 seconds with real pointer
events. Intel Xeon at 2.10 GHz with 4 virtual cores, Linux, Chromium 159 headless, canvas of 1417 × 992
pixels. **No graphics card**: WebGL runs on the processor (SwiftShader).

| Time                                                  | Median  | p95     | Max     |
| ----------------------------------------------------- | ------- | ------- | ------- |
| Token moved: engine                                   | 0.7 ms  | 1.0 ms  | 1.8 ms  |
| Token moved: engine and passing the drawing to WebGL  | 1.2 ms  | 1.7 ms  | 2.8 ms  |
| Door toggled, all computed again: engine              | 6.8 ms  | 9.3 ms  | 10.2 ms |
| Door toggled: engine and passing the drawing to WebGL | 9.4 ms  | 12.0 ms | 13.8 ms |
| Between two frames of the drag, updated or not        | 16.7 ms | 50.1 ms | 83.4 ms |
| One move, until the software graphics have finished   | 44.6 ms | 59.3 ms | 83.3 ms |

Computation is well under the target of 16 ms. Drawing on this machine is not smooth: about 16 updates
per second, because the processor fills every pixel. **How smooth it is with a graphics card has not
been measured**: run the script with `HEADED=1` on such a computer.

To check the pictures, about 149,000 pixels of screenshots were compared with `viewPoint`, on 8 maps,
with every ambient light, 5 views, doors toggled and a blinded character. Pixels near walls, openings,
tokens and the borders between areas were left out. All agreed except one, which was on the smoothed
border between two floor colors.

## Consequences

- PixiJS generates code at run time, which the content security policy of the server forbids (note
  0009). So its `pixi.js/unsafe-eval` module is imported.
- Indoor zones are drawn with the even-odd rule of the engine (note 0025), so they can cross themselves. On
  the ground of the demo, whose color is filled by PixiJS, such a zone would still be wrong.
- Walls are drawn as thick lines, and sight ends at their middle, so only the half on the visible side
  appears.
- If the browser takes the graphics memory away, the textures are drawn again when it returns.
- In production the server answers `/demo` with `index.html`.
- Zooming can keep this scheme: the textures follow the canvas, not the map. The map view does so for the light
  (note 0025), without the map texture.
