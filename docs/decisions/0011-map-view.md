# 0011: Map view

## Context

The GM screen, the players' screen and the public preview show the same thing: an image with a grid and
tokens, which can be moved and zoomed. The renderer of the demo (note 0008) draws light and sight, but
it always shows the whole map, generated and without an image. Typical maps are 6600 × 4000 pixels,
more than the largest texture of some graphics cards.

## Decision

**Interface.** `createMapView(container, options)` in `apps/web/src/rendering/map-view.ts` returns a
view that fills its container. `update(model)` receives all that is shown as plain data, in pixels of
the image, so a correction of the grid moves nothing over the drawing. The view knows nothing of React,
scenes or rules. The players' screen passes `isInteractive: false`: no listener is added at all.
Keyboard shortcuts belong to the page, which calls the functions of the view.

| Files                                                   | Content                                    |
| ------------------------------------------------------- | ------------------------------------------ |
| `camera`, `squares`, `tiles`, `token-board`, `initials` | Plain logic, without the browser or PixiJS |
| `shapes`, `shape-instances`, `tool-pointer`, `retries`  | The same, for the tools and for loading    |
| `map-input`                                             | From pointer and wheel events to gestures  |
| `bitmaps`                                               | Loading and cutting images                 |
| `pixi-*`                                                | Drawing                                    |

**Tiling.** The image is decoded once and cut with `createImageBitmap` into tiles of at most 2048
pixels, a size that every card with WebGL 2 accepts. Each tile is copied to the graphics memory with
its mipmaps, and its bitmap is closed at once. The image appears when it is complete, and the previous
one is freed before. Because nothing remains in the page to copy again, the automatic release of PixiJS
is off for these textures, and if the browser takes the graphics memory away the image is loaded again.
Token images are cut in a circle of at most 512 pixels when loaded, which needs no mask while drawing,
and tokens with the same image share it.

**Camera.** It is the point of the map in the middle of the view and a scale. That point is always on
the map, and the scale goes from half of the one that fits the map to 8, so the map cannot be lost.
The whole map, or the rectangle asked with `showRect`, stays in view when the size changes, until the
camera is moved. `onCameraChange` tells the page after each frame in which the view moved or changed
size, for what it places over the map. A mouse wheel zooms and two fingers on a touchpad pan. Browsers do not tell them apart,
so the first event of a gesture decides: lines or whole notches are a wheel.

**Squares.** The columns and rows are those with their middle on the map. Snapping and the events use
this same rule, so there are no coordinates beyond the last one, and a grid that is slightly too large
does not lose its last column.

**Drag and confirmation.** `token-board` keeps the drag apart from the model. An update during a drag
changes the tokens and leaves the drag alone, unless the dragged token is gone, can no longer be dragged
or belongs to another map. The position is computed from the pointer on the screen, so the map can also
move or zoom under a dragged token. Holding shift at the release skips the grid.

After a drop the tokens wait in their new place and the page decides, with `onTokensMove`:

- it updates the model with the new positions: they stay;
- it returns nothing: the next update, or one second, sends them back if their position is the old one;
- it returns a promise, for a server that must answer: updates about something else are ignored until it
  is settled. If it is rejected the tokens go back at once, otherwise the rule above applies.

A token can be dropped again while it waits. The view keeps its moves in order: the model reaching an
earlier one confirms only that, and the token stays in its last place until the last move is confirmed or
refused. After a refusal it goes to the position in the model, which is the last confirmed one. So a
different position from outside wins as soon as nothing is awaited.

**Tools.** A drag is offered first to `onDrag`, and is for tokens and the map only if that returns false.
After a `start` there is one `end` or one `cancelled`, always. The view cancels it on Escape, a second finger,
another map, a lost pointer and a window without focus. It takes Escape itself, before the shortcuts of the
page, and only during a drag, so no tool can forget it. Positions are computed again when the map moves under
a still pointer, and are told once for each frame, before drawing, so what a tool draws at once in answer is in the
same frame. A finger draws only if the other one is not down: a palm does not disturb a pen.

**Shapes.** `draw(owner, shapes, layer)` takes plain data. Each owner is one draw call, with one instance for
each segment, circle or triangle, and the shader computes widths, dashes and smooth borders. So a zoom changes two numbers,
where `Graphics` of PixiJS would have to be built again for lines as thin at every zoom. The numbers of a shape are
kept as long as the same object is given. `findShape` is the search for what is near the pointer.

**Images that fail** are tried again after 1, 2, 4, 8 and then every 15 seconds, and at once with `retryImages`.
An answer such as 401 or 404, or a file that cannot be read, is tried three times in all, because a
refusal can come just before the permission. Then only `retryImages` asks again.

**Layers.** From the bottom: image, grid, shapes, places left by dragged tokens, tokens, shapes with `above`.
They are children of one container in the coordinates of the map. Light and fog can
follow note 0008, with textures as large as the canvas.

## Measurements

Chromium 159 headless, 4 virtual cores, **no graphics card**: WebGL runs on the processor, and the
graphics memory is that of the graphics process. Canvas of 1400 × 900 pixels, 62 tokens.

- PNG of 6600 × 4000 pixels: 1.1 s from `update` to the screen. The graphics process goes from 124 to
  306 MB, with 395 MB just after loading. In theory the tiles and their mipmaps take 141 MB.
- JPEG of 16384 × 16384 pixels: 2.2 s, and 1.6 GB in the graphics process.
- Between two frames while a token is dragged: median 16.8 ms, p95 50 to 67 ms. Not measured with a graphics
  card.
- 500 walls, 200 openings and 500 handles, 200 frames each, map fitted or zoomed in, development build. Time in the code:
  one wall replaced, 0.5 ms in `draw` (p95 0.9) and 0.1 ms in the frame; pan and zoom, 0.1 to 0.2 ms in the frame (p95
  0.4). The first `draw` takes 8 ms. `findShape` takes 0.1 ms. Between two frames 41 ms, against 35 ms without
  shapes, all spent by the processor in the place of a graphics card.
- After 200 views created and disposed of, each round of 50 adds about 0.6 MB to the page and 6 MB to
  the graphics process.

## Consequences

- A polygon that crosses itself is not filled correctly. Lines with transparency are darker where two segments
  meet.
- Two fingers that do not arrive together can start a drag, which the second one cancels.
- A token with an invalid color makes `update` throw. Checking it is left to the caller: the schema
  already accepts only valid ones.
- The page must load images with `fetch`, which the content security policy allows from the server. The
  preview can pass a file chosen by the visitor as it is, without an address.
- Magnified several times, the smoothing stops for half a pixel of the image between two tiles.
- A wheel that sends fractions of a notch pans instead of zooming, and zooms with the control key.
- Safari reports a touchpad pinch with its own events, which are not handled and not tested.
- PixiJS keeps a small timer of its own, but nothing is drawn while nothing changes.
