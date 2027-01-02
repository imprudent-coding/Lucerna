# 0028: Measuring

## Context

The GM measures distances during play. The 2014 rules count squares, with an optional rule for diagonals, and
leave open what a path with several legs or a wide token does on a screen.

## Decision

- **The count** is `countLegs` of the engine, and the tool is in `gm/tools/measure`. Nothing is saved or sent.
- **Diagonals** count as any other step, unless the GM chooses 1, 2, 1, 2. The browser remembers it, as it
  changes nothing for others.
- **The alternation goes on from one leg to the next**, so a path is worth the same however it is divided.
- **A token of several squares counts from its square nearest to the other end**, at the start and at the end, as
  reach does in the 2014 rules. For any size, its own squares are worth 0 and those around it 1. In the
  middle of a path only the square that was clicked counts: the path turns there.
- **Only the start is drawn in the middle of a token.** The end is drawn in the square under the pointer.
- **The label is an element of the page**, not a shape of note 0011: it needs its own size to stay in the map
  area and away from the pointer.
- **Without a grid** there is no measurement, as the squares would be false.

## Consequences

- The line can be longer than the distance that is written, by the part that is over the tokens.
- A leg that ended on a large token can become longer when another one is added after it.
- Walls and differences in height are not considered.
