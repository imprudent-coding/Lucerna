# 0020: Scale and grid

## Context

A GM has an image and wants a map with the right squares in a few clicks. Some file names have the size in
squares, many maps have a drawn grid, others have none. A wrong suggestion is worse than none: it looks
right near one corner and is wrong far from it.

## Decision

### The steps

An image becomes a scene as soon as it is uploaded, with the grid of its name or a provisional one. Then the
scale step opens. It is a tool like the others, so it can be opened again at any time. It changes nothing until
it is confirmed, with one `set_grid`. A saved grid is where the next correction starts, and the drawing is searched
again only if the user asks.

A scene must have a grid, so a new one without any suggestion gets a provisional one, with 30.7 squares on the longer
side. No map has that number, so it is recognized after a reload too: it is not shown, to the players either, and the
list of the scenes says that the grid is to set. `packages/table` has it, and keeps it provisional when the image is replaced.

The name of the file is kept only in the window that uploaded it, until the grid is confirmed. After a reload, the scene still has the grid of its
name, and the search in the drawing can be asked again.

### From the name

`gridFromName` in `packages/engine/src/grid`:

- a size such as `33x20`, if the two sides of a square differ by at most 1.5%, with at least 5 squares on a side, of
  16 to 400 pixels. `1920x1080`, dates and `16x9` are not squares. Feet and metres are converted, 5 feet or 1.5 m for each square,
  if the squares are whole. Yards, centimetres and pixels are refused;
- otherwise pixels such as `70px`, if the image has a whole number of those squares;
- nothing, if two sizes that fit disagree, or if the name speaks of hexagons.

If the drawing has a grid of about the same size (3%), its exact size and offset are used. If its
squares are those of a name such as `33x20` divided by 2, 3 or 4, they can be tiles and the name wins. Pixels such as
`200x200 pixel` fit most images, so there the drawing wins. Otherwise the drawing wins, as the
name can count a border or another unit, and the step says so.

### From the drawing

`findGrid` is plain code without libraries, in a worker. It reads the whole image, as a smaller copy would lose
thin lines and fractions of a pixel.

1. **Lines.** A point counts if it is darker than both the points at a certain distance on its sides, or lighter than
   both. So the edge between two floors is not a line. The difference is cut at 6 levels: a wall counts as much as a
   faint line, and the long lines win.
2. **Bands.** The mean is made for each column of pixels in 6 horizontal bands, and for each row in 6 vertical ones.
3. **Distance.** An autocorrelation gives the likely distances, and a comb moved over the lines gives the size in fractions
   of a pixel. Both directions must have the same size.
4. **Confidence** is the part of the expected lines that is seen, counted in each band.

**It proposes nothing** if:

- less than 80% of the lines are seen, in one of the directions. This excludes walls that follow a grid which is not drawn,
  grids only inside the rooms, and turned grids, since their lines are not in the same place in each band;
- there are fewer than 5 squares on a side, or squares smaller than 16 or larger than 400 pixels;
- other lines divide the squares in many places, or some of the lines are stronger than the others at regular distances:
  then the squares could be tiles, or groups of squares;
- in a quarter of the image there are stronger lines at the same distance in other places, or in a third of it the lines
  are on average more than half a pixel away from their place: it can be a second floor on the same sheet, or only the faint
  shadow beside the real lines;
- the lines are much stronger in one direction, as the joints of bricks.

## Measurements

Right means within 5% of a square over the whole map. 550 pictures, not used while writing the search, made from
generated maps, with sizes, offsets, widths, noise and JPEG quality chosen at random:

| Drawing                                     | Right | Wrong | Nothing |
| ------------------------------------------- | ----- | ----- | ------- |
| Clear grid                                  | 50    | 0     | 0       |
| Clear grid over floor tiles of another size | 47    | 0     | 3       |
| Clear grid inside a border                  | 41    | 0     | 9       |
| Faint grid, 4 to 9 levels                   | 31    | 0     | 19      |
| Turned by 0.3 to 1 degrees                  | 0     | 0     | 50      |
| No grid                                     | 0     | 0     | 50      |
| No grid, with floor tiles                   | 0     | 0     | 50      |
| Hexagons                                    | 0     | 0     | 50      |
| Two floors with equal squares on one sheet  | 4     | 0     | 146     |

The two floors are right when their squares happen to be on the same lines.

On 4 virtual cores, with a map of 6600 × 4000 pixels, the answer in Chromium comes about 2 s after the file is chosen,
upload included. The page does not stop.

## Consequences

- A floor with regular tiles and clear joints over the whole map looks exactly like a grid, and is proposed. The step
  always asks to compare the lines with the drawing.
- All measurements are on generated pictures: real maps can only be tried by who has them.
- The grid of a scene has no color, opacity or visibility: in the scale step the grid can be hidden only to look at the
  drawing. Saving them needs new fields in the schema.
- There is no command to duplicate a scene.
- A turned map cannot be used with a straight grid, and the program does not turn it.
