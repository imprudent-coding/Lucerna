# 0020: Scale and grid

## Context

A GM has an image and wants a map with the right squares in a few clicks. Some file names have the size in
squares, many maps have a drawn grid, others have none. A wrong suggestion is worse than none: it looks
right near one corner and is wrong far from it.

## Decision

### The steps

An image becomes a scene as soon as it is uploaded, with the grid of its name or a provisional one. Then the
scale step opens. It is a tool like the others, so it can be opened again at any time. It changes nothing until
it is confirmed, with one `set_grid`. A grid that is only provisional is not shown and cannot be confirmed.

The name of the file is kept only in the window that uploaded it. After a reload, the scene still has the grid of its
name, and the search in the drawing can be asked again.

### From the name

`gridFromName` in `packages/engine/src/grid`:

- a size such as `33x20`, if the two sides of a square differ by at most 1.5%, with at least 5 squares on a side, of
  16 to 400 pixels. `1920x1080`, dates, `16x9`, and sizes in feet, metres or centimetres are not squares;
- otherwise pixels such as `70px`, if the image has a whole number of those squares;
- nothing, if two sizes that fit disagree.

If the drawing has a grid of about the same size (3%), its exact size and offset are used. If it has another, the
name wins: the drawing may have smaller tiles.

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
- the lines are much stronger in one direction, as the joints of bricks.

## Measurements

Right means within 5% of a square over the whole map. 300 pictures, not used while writing the search, made from generated maps, with sizes, offsets,
widths, noise and JPEG quality (20 to 90) chosen at random:

| Drawing                                        | Right | Wrong | Nothing |
| ---------------------------------------------- | ----- | ----- | ------- |
| Clear grid, sometimes with tiles on the floors | 116   | 0     | 0       |
| Faint grid, 4 to 9 levels                      | 44    | 1     | 27      |
| Turned by 0.3 to 1 degrees                     | 0     | 0     | 58      |
| No grid, sometimes with tiles                  | 0     | 0     | 54      |

The wrong answer has squares four times too large: a grid that almost disappears in the noise, over tiles of another
size.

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
