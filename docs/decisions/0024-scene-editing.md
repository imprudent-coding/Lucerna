# 0024: Editing walls, openings, lights and zones

## Context

Three parts of the interface change what is drawn on a scene. They need the same rules for joined walls and for
doors, an undo for every action, and protection when two windows of the GM change the same scene.

## Decision

### One command

`edit_scene` is one action of the editor: all of it is done, or nothing.

| Field          | Content                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------- |
| `remove`       | Elements taken away or replaced: the id, and a fingerprint of how the sender saw them             |
| `put`          | Elements as they will be, whole, each with its kind and its place in the list                     |
| `ambientLight` | Optional: before and after                                                                        |
| `tolerated`    | Optional, for an undo: ids of openings off the walls, or zones that cross themselves, from before |

It is refused with `not_applicable`, a `reason`, and the `id` of the element:

- **`changed_elsewhere`**: an element to remove is missing or different, or a new one has an id already in use. So a
  command never overwrites what another window did, and a client cannot take over an id. An id of an effect is
  refused by the schema.
- **`zone_crosses_itself`**: also if it only touches itself.
- **`opening_off_wall`**: an opening that was on a wall, or is new, would have none. It covers openings that the
  edit does not name, such as a door that another window has just put on the wall.

The fingerprint is a hash of 64 bits of the element, whatever the order of its fields. It is not a protection from a
GM who wants to fool it, and neither is `tolerated`: a GM can only spoil their own map, and the engine draws both
cases correctly.

The rules on zones and openings are in the command and not in the schema, so what was stored before still loads.

### Helpers

They are pure functions in `packages/table/src/editing`. Each takes a scene and returns a new one, in which what did
not change is the same object. The window draws it as a preview, and `makeStep(before, after)` makes the command and
its undo. So a new action needs only a function from scene to scene.

- **A corner** is every point of a wall in the same place (`EPSILON`). Moving it moves all of them.
- **A wall that ends along another** (a T) follows it when that one moves or turns, with a corner or, with `stretch`, as a
  whole. It keeps its place in proportion, and so does what ends on it in turn, also when walls end on each other in a circle.
  It stays if the other wall still passes there. If it ends where two walls cross, it goes where they cross now; if they no
  longer do, it stays on the one that did not move, and the two that moved apart are left open. A wall that goes past the
  other, without a point on it, does not follow.
- **Openings keep their width** and their place in proportion when their wall changes length. They move aside to fit, and
  when there is no more room they shrink just enough to fill the wall. Below 4 pixels, twice the tolerance, they go away: a
  narrower one could count as on a wall while it is mostly beyond its end.
- **A new opening does not overlap another**, also of a wall almost parallel: there a secret door would hide a part of it
  from the players.
- **`removedOpenings(before, after)`** lists the openings that went away, so that the window can tell the GM.
- **No opening is left off its wall.** The helpers move it, shorten it to the part that still has a wall if that is at
  least half, or take it away in the same step. The command refuses what remains. Those that were already off, from an
  import, stay as they are.
- **Dividing a wall** inside an opening happens at its nearest end, so an opening always belongs to one piece.
- **Moving a whole wall** can take the joined corners along or leave them: the interface chooses with `stretch`.
- **A room** uses existing walls within 2 pixels of its sides, and its new walls end exactly on them.
- **Coordinates are not rounded**: on a slanted wall even a hundredth of a pixel would open a gap.
- **Snapping** prefers corners, then walls, grid points and half squares, whatever is nearer. On a wall it goes to where a
  grid line crosses it, if that is near too.

### While dragging

The window computes the preview from the scene as it was before the drag, and sends one command on release. Starting
from the previous preview would lose the width of a door squeezed for a moment.

Saving a scene writes all of it, and the GMs receive it whole. With 500 walls of one segment each, on the computer of
note 0005, moving a corner sends 0.8 kB and the windows receive 38 kB. The command takes 10 ms, 14 in the slowest 5%,
with saving and the players' view; helper and command together are made in 2 ms. That is once for each action, so
nothing was added to send less.

### Undo

- Each window has its own `History` for each scene, in memory. The server knows nothing of it: an undo is an `edit_scene`.
- If someone changed the same elements meanwhile, it is refused. That step is then dropped, otherwise it would block those
  before it.
- Elements are recognized by content and not by revision, so undo works after a reconnection. After `connection_lost`,
  `isDone(scene, edit)` on the next state tells if the command had been done.
- It is exact, the order of the lists included, if no other window changed the scene in between. Otherwise the elements are
  exact, but new ones can have another place in the list. Nothing depends on it except the drawing order.
- A window keeps 200 steps, until it closes. Changing the image to another size makes the steps before it invalid.
- `set_door_state`, `reveal_secret_door` and `set_ambient_light` stay as they were. They are steps too, if the window calls
  `makeStep` with the scenes before and after. Without it, undoing the insertion of a door opened since is refused.

### The players

They receive what note 0006 says and nothing new. A secret door put on a wall changes nothing in the message: a test compares
random scenes with and without their secret doors, and the walls are always the same. This is so by construction: a secret
door with whole wall all along it is not used to make the walls for the players.

Only moving a wall over another, or two walls that cross almost in parallel, can bring a secret door over a visible opening.
The secret door wins, as in the GM's view, so the visible one becomes shorter. Its new end was the end of the secret door, up
to 4 pixels off the line: that gave the place away. Now it is on the line of the visible opening, and in whole pixels if that
one is, as if it had been drawn shorter.

## For the import (phase 5)

Version 1 of the file allows zones that cross themselves, so `parseVttScene` must go on accepting them. The import leaves
them out, and lists them for the GM to draw again. It names openings off the walls in `tolerated` and shows them for review.
A large file does not fit in one message: see below.

## Consequences

- `PROTOCOL_VERSION` became 4.
- A message has at most 256 KiB, and a larger one closes the connection. That is about 1,000 simple walls changed at once,
  undo included. The interface must check the length before sending.
- The reasons have no text yet: the interface shows the one of `not_applicable` until it adds them.
- A wall moved over another can bring two openings to the same place. Only the insertion refuses an overlap.
- A new kind of element needs an entry in `LISTS` of `edit-scene.ts` and one in the command.
