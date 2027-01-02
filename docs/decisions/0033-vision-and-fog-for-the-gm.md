# 0033: Vision and fog for the GM

## Context

The GM chooses what the players see (notes 0027 and 0030), and must never be wrong about it. The GM's page has the whole
state of the table, but not the view that the server sends to the players.

## Decision

### What the players see

`gm/vision/use-vision.ts` makes the view with `playersView`, the function of the server, on the state that the server sent. The
switch (Y) puts `Shown`, the component of the players' page, over the map, with that view. So there is no second way to compute or
draw it. Nothing of it changes the view or the camera of the GM, and any tool that needs the map closes it.

The crossed eye on a token says that it is not in that view. On a scene that the players do not see there are no marks: the badge and the
border already say it.

**Frozen.** The server keeps the last picture and does not send it to the GM. The page remembers the last state before the freeze,
which gives the same view. A page opened later, or that lost the connection in the meantime, says that it cannot show the picture.
Unfreezing goes back to the last mode that was not frozen, even after a curtain, or to the default if the page does not know it.

### The modes

The three used at each turn have a button in the top bar, and the other two are in the menu, which explains all five. The keys are 1 to 5, and
do nothing while the map is being edited.

At 1024 pixels, in Italian, the top bar has room only for who sees what. So "Show this scene" is on the map, beside the badge that says that
only the GM sees it, and below 1440 pixels the rest of the bar loses its text and keeps its name for the pointer and screen readers.

Between the top bar and the map is a row for what must not be forgotten: the frozen screen, the switch, and the warnings. It takes its place
from the map instead of covering it. The warnings are read from the view: no character, none who can see, and a cover that the mode
`everything` ignores.

### The fog

- **The drawing** is stripes where the map is covered and dots where it is revealed, with a border: a pattern and not a shade, as light is.
  Its lengths are those of the page at every zoom. `MapView.markFog` takes the cells, outside of `MapModel`, so a stroke does not draw
  the rest of the page again.
- **Before the answer** a stroke is drawn by `applyCommand` on a scene without tokens, so the cells are those that the server will make. Of a
  brush only the new part is applied. A refused stroke goes away.
- What the GM does to the fog is sent one thing after the other, so an undo always takes back the stroke before it.
- **Ctrl+Z** in the tool is the undo of play of note 0027: the last thing done by any window, and the button says when it is not fog.
- Covering all, revealing all and forgetting the explored places ask nothing, because they can be undone.
- With the keyboard the arrows choose a square and Enter paints it.

## Measurements

Chromium headless, 4 virtual cores, no graphics card, built server.

- The preview and the real players' screen, at the same size and two pixels for each one of the page: no different pixel in nine
  states, with every mode, fog, a turn, a blinded character and a frozen screen.
- A stroke of 300 movements on a map of 8018 × 6018 pixels: about 1.5 ms of JavaScript for each frame. The median between two frames is 25 ms, and
  22 ms while the pointer only moves, as the processor draws in the place of a graphics card.

## Consequences

- The preview has the proportions of the GM's map. On a TV with others, more or less is seen around an area that the GM framed.
- While it is open the browser keeps the image of the map twice in the graphics memory.
- A stroke longer than 2,000 points is sent in parts, and each is a step to undo.
