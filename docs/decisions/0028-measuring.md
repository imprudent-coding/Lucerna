# 0028: Measuring

## Context

The GM measures distances during play. The 2014 rules count squares, with an optional rule for diagonals, and
leave open what a path with several legs or a wide token does on a screen.

## Decision

- **The count** is `countLegs` of the engine, and the tool is in `gm/tools/measure`. Nothing is saved or sent.
- **Diagonals** count as any other step, unless the GM chooses 1, 2, 1, 2. The browser remembers it, as it
  changes nothing for others.
- **The alternation goes on from one leg to the next**, so a path is worth the same however it is divided.
- **Only the start goes to the middle of a token.** The end is the square under the pointer: a large creature
  is reached at its nearest square, not at its middle.
- **Half a square does not count.** The middle of a token two squares wide is on a corner, so the squares that
  it covers are worth 0 and those around it 1.
- **The label is an element of the page**, not a shape of note 0011: it needs its own size to stay in the map
  area and away from the pointer.
- **Without a grid** there is no measurement, as the squares would be false.

## Consequences

- From a token three squares wide or more, the squares between its middle and its side count too.
- Walls and differences in height are not considered.
