# 0030: Vision of the players

## Context

Note 0027 says what each vision mode sends and who looks. It leaves open when a token is in sight, how the places explored are
kept, and what happens while the players see nothing.

## Decision

### When it is computed

`applyCommand` adds to the changes of each command what the players learn from the new state: the monsters met and the places
explored. They are saved and sent together, so no view is ever made from a state in between. `observe` does it, and applied to its own result it
changes nothing. `playersView` uses it too, so the first view of a campaign of an older version is already the one that its first
command will save, and that command sends nothing.

`Sight` keeps the last walls, lights and looks, and recognizes them by their content. It makes things faster and never different: a test
compares it with a new one after each of thousands of random commands.

### A token in sight

**At least four of the places looked at, which are five for each side of a square, over the disc that the screen draws.** That is a fifth of a token
of one square, and the same area for a larger one.

- One place is not enough: a wall drawn a little away from the grid would show the edge of who is behind it.
- A share of the whole token would hide a giant of which a full square is in sight.
- A place counts if it is seen now, as the engine says for the drawing, and is not in a covered cell.
- So **the screen must draw a token in the view whole**, also where its edge is in the dark. Less than a fifth is never sent, and the
  screen shows an empty piece of floor there.

The tokens of the characters that look are always in the view. The other characters, with `active_only`, are seen like anyone else.

### Places explored

- **Cells** are the smallest of whole pixels that give at most 65,536 of them and 512 on a side. So a mask is at most 8 KiB, whatever the
  map. On one of 8000 × 6000 they are 28 pixels wide: with the whole map on a full HD screen that is less than 6 pixels of the screen, which the
  smoothing of a texture hides. They do not depend on the grid, so correcting it loses nothing.
- **A cell is explored if its center is seen.** So a thin wall does not let the next room through, but for half a cell.
- **Only what the screen shows is explored.** Nothing under the GM's cover, and with `active_only` nothing that only the others see. With
  `everything` there is no fog, and what the party sees is explored all the same; all monsters not hidden become known.
- **A move counts from where it ends**, not along the way: the server receives only the end, and a straight line could cross walls.

### While the players see nothing

With the curtain lowered or the screen frozen, **nothing is learned or explored**. Where the party went meanwhile **stays
unexplored**: when the players see again, only what is in sight then is added. The GM uses these two to prepare or to move things, and what
passed in front of a token moved by hand was not seen by anyone. A monster hidden in the meantime is forgotten all the same.

**Frozen.** The server keeps the last view before the freeze, also if no players' screen was open. A screen that opens receives it, then
`frozen`. The files served are those of that view.

- The curtain works while frozen. When it rises the players still see the curtain, because it is the last thing shown.
- The view is only in memory. After a restart, or when every screen of the campaign has closed, a screen that opens learns only that it is frozen, and has
  nothing to show until the GM unfreezes it. The view cannot be made again: the state has changed since.

### The GM's fog

- The last stroke wins: covering removes `revealed`, revealing removes `covered`, erasing both.
- A brush takes at least one cell. The work of a stroke depends on its points and on the rows of cells, never on its radius.
- **Clearing the exploration** explores again at once what is in sight. If that is all there was, it is not a step.
- **Another image** of the same proportions converts the masks. A cell of the new one is covered if it touches one that was, so nothing covered
  appears, and is explored or revealed by its center. With other proportions it is another drawing: only the cover stays.

### Slow lines

The players receive whole views. While a line is busy with one, only the newest of those that wait is kept, so a screen never lags behind by a
queue of old moves. `frozen` does not replace the view before it.

## Measures

8000 × 6000 pixels at night, 500 wall segments, 10 lights, 5 characters and 20 monsters. Node 22, from the command to the message, saving
included, with `pnpm --filter @lucerna/server bench:vision`:

| Command                               | Median  | Slowest 5% | Worst   |
| ------------------------------------- | ------- | ---------- | ------- |
| A character moves and explores        | 4.1 ms  | 5.8 ms     | 11.2 ms |
| The same, one every 50 ms             | 5.6 ms  | 7.6 ms     | 11.6 ms |
| A monster moves                       | 2.7 ms  | 3.8 ms     | 6.7 ms  |
| A door opens or closes                | 13.9 ms | 18.0 ms    | 29.3 ms |
| 2,000 points of fog, smallest radius  | 28.9 ms | 41.7 ms    | 46.1 ms |
| 2,000 points of fog, radius of 65,536 | 13.6 ms | 15.2 ms    | 16.5 ms |

The view is 72 kB, of which the explored places are 11 kB and most of the rest the walls. Sending the explored places apart
would save little, and there would be two messages to keep consistent. So the view stays one.

## Consequences

- The time of light and sight is bounded, as note 0005 says. On a scene past the limit some lights are dark and some tokens are not in sight.
- The server looks at the walls and openings **as the players' screen receives them**, not as they were drawn. So the two see the same, also past a limit.
- A monster smaller than the gaps between the places looked at, or seen through a slit, can be drawn late by a step.
- `packages/table/test/vision-oracle.test.ts` finds tokens and cells again with rays, without the engine, on random maps.
