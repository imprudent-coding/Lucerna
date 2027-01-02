# 0026: Editor of the map

## Context

The GM draws walls, openings, lights and zones. All of them change the scene with
the steps of note 0024, and none may disturb play.

## Decision

**One mode.** "Edit the map" (D) is a tool of the GM screen (note 0016) in `gm/editor`, with tools of its own. While it is
active it takes every event of the map, tokens cannot be selected or moved, and the keys that change what the players see
do nothing (`pausesPlay`). The panel, the toolbar and a label on the map say that it is active. V goes back to play.

**To add a tool**, create `gm/editor/tools/<id>/index.tsx`, which exports an `EditorTool`. `import.meta.glob` finds it.

- `usePointer` gives mouse, fingers and the cursor of the keyboard as one pointer. `aim` says where a point goes, and
  `snapSign` draws what it is on: a ring for a corner, a diamond for a wall, a cross for the grid.
- `editing.preview(scene)` shows a scene that is not saved, with its light. `editing.commit(before, after)` saves it as
  one step. Undo and redo then work without more code.
- `useToolHistory` is for a tool with something unfinished: undo takes back its last corner, or cancels the drag.
- Openings, lights and zones are drawn by `elements.ts`, the one place for the looks, and found by `find.ts`. The
  selection keeps ids of any kind, as `moveElements` and `deleteElements` do, so the same tool can select them.
- The keys of the tools are digits, as the letters belong to the whole screen.

**Edits before their answer.** `SceneEdits` shows an edit at once, over the saved scene, so the next one can start from it.
If the server refuses it, it goes away with its reason and its step. After a lost connection the next state tells which
were done (`isDone`): the others are taken back. Without a connection nothing is accepted. The undo lasts until the
table is left.

**Large edits.** An edit is measured before sending it, **and so is its undo**: deleting is a short message, but taking it
back would not be. Above 255 KiB it is not done, and the GM is asked to select fewer walls.

**Snapping** reaches 12 pixels of the page, but not more than 0.3 squares, or 0.2 for the grid: on a map seen whole there
would be no free place between two points. A grid that nobody has set attracts nothing.

**Openings.** When an edit takes doors or windows away with their wall, a notification says how many.

They are put with one tool, with the type (T) and the width (B: half a square, one or two). The start of a new one is on a
line or a half line of the grid, so that a door fills a square; on slanted walls nothing attracts. The preview is where the
click puts it, and a red cross says why it cannot be there. The place is looked for only on the wall under the pointer, as
where two walls cross the other is as near. In the selection tool they slide along their wall, and have handles at the
ends only when selected, or those would hide the corners of the walls.

**Looks.** Each element has a form of its own, with a dark edge for light and dark maps: a wall is a thin line, a closed door
a thick bar, an open one a gap with its leaf and a swing, a window a bar with a line inside, a secret door a dashed bar with
an S, the first letter in both languages. Widths are in pixels of the page, so they are told apart also from far away. They are
drawn after the light. The editor has a legend. The side of the leaf says nothing: the scene has no such data.

**Lights.** `Selection.tsx` is the selection tool. The tool of the lights is the same component with only the lights to take,
where a click on an empty place puts one. So what was just put can be moved, resized, copied and changed without another tool.

- Only the middle of the squares attracts a light, and a light never stays on a wall: there it would reach nothing (note 0005).
  Near a wall it goes a tenth of a square away, on the side of the pointer. `lights.ts` does it for every light that is put,
  moved with others or copied. A copy is never on another light.
- The light just put is selected, but the kind, the sizes and the color chosen then are for the next one. To change
  it with them, it is clicked first.
- The circles of the selected lights are dragged from any point, but a click on them is for what is under them, as another light
  is often put there. A circle moves alone until it meets the other.
- What is typed, or tried in the color chooser of the browser, is a preview. It is one step when the field is left.
- The presets have the radii of the 2014 rules. The "magic light" is that of the cantrip.

**Zones.** They are drawn corner by corner as with the pen (`use-outline.ts` is of both), as a rectangle with a drag, or from the walls of a room.

- A side that crosses another is refused before it is put, and a corner that would do it goes back. What cannot be closed stays there
  to be corrected, also if the GM changes tool or goes back to play.
- `rooms.ts` finds the room: it divides the walls where they meet, leaves out those that lead nowhere, and follows the walls around
  the point. It needs walls that meet within a hundredth of a pixel, as the light does not pass there. Doors count as walls.
- The other zones attract as the walls do. Where a zone runs along a wall, the wall is taken, unless the zone is selected. A click
  inside a zone selects it, a drag from there draws a rectangle.
- Moving a wall leaves the zones where they are.
- The name of a zone goes where no wall crosses it. Only if no such place is wide enough, walls can be behind it.

In play lights and zones are not drawn, as their effect is seen.

**Ambient light** is in the top bar, with K, in play too, and in the two tools that depend on it. It is an edit like the others, so the
undo of the editor takes it back.

**Pen.** A click ends the wall only where the last click was, as in a double click: within 6 pixels of the page, or 12 for
a finger. The corner as drawn does not count, as snapping can take it near the next click. The first corner closes the shape
where it is drawn too. The corners of the drawing do not attract, so an outline can have them close to each other. One edit for the whole wall. Escape leaves the segment that follows the pointer and keeps the corners already put,
as losing 60 of them would be worse than one undo. So does changing tool.

**In play** the walls stay visible to the GM, thin and under the tokens. `Doors.tsx` opens and closes a door with a click,
with the selection tool only. It is hit within 12 pixels, 22 with a finger, or 0.15 squares if that is more, on its leaf too. A
token over it wins, a drag does nothing, and Shift is left to the selection. What was selected stays so. The second
click of a double click does nothing, or the players would see the room behind for a moment. A secret door opens a
menu with "Reveal to the players". O goes through the doors, and Enter uses the chosen one until something else is selected.

**Doors opened in play enter the undo list of the editor.** They are edits like the others, with `edit_scene`: shown at once,
put back if refused, and recognized after a lost connection. Outside the list, undoing the insertion of a door opened since
would be refused (note 0024). So undo in the editor first takes back the doors opened after the last edit, and a door opened in
play empties what could be redone. Undo and redo say the new state of the doors and of the light outdoors, as the players see them. In play there is no undo: another click does the same. If two windows use the same door
at the same moment the second is refused, and the door stays as the first left it, not changed twice.

**Keyboard.** The arrows move a cursor, by squares or finer with Shift. Enter is the click; on a corner, or on a wall
already selected, it takes it and the next Enter leaves it. With the selection tool, Tab goes through what is drawn and then
out of the map, and the page keys through its corners or circles.

## Measurements

Chromium headless, 4 virtual cores, no graphics card, built server, 500 segments and 10 lights at night. Time in the code
for each move of the pointer, rendering and drawing calls included, mean of 150.

| Move          | Light on | Light off |
| ------------- | -------- | --------- |
| A corner      | 6.5 ms   | 2.9 ms    |
| All the walls | 5.7 ms   |           |
| The pen       | 1.8 ms   |           |

No message is sent during a drag. The frames take 60 to 85 ms there, spent by the processor in the place of a graphics card.

## Consequences

- Daylight does not enter a zone from its windows. The GM puts a light there, as the panel says.
- Some systems use Alt with the mouse to move windows: there, N switches snapping.
- A drag from an empty place draws a rectangle, so the map moves with the space bar, the middle button or two fingers.
- Leaving the table while the connection is lost loses the wall being drawn.
