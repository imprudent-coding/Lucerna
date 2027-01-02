# 0005: Light and vision

## Context

The engine computes what each creature sees and what each source lights, for 500 wall segments, 10
lights and 5 characters, in under 16 ms. Both screens need it in two forms: areas to draw, and
answers about one point, such as whether a token is visible. The two must agree, and no light may
leak through a corner.

## Decision

**Nearest wall for every direction.** From an origin, each wall covers a range of directions. The
ranges are merged in pairs, like a merge sort, keeping the closer wall in each direction. The result,
a `Reach`, is a sorted list of directions with the wall met first in each. Its cost grows with
n log n, and walls that cross need no preparation: the crossing is found while merging. A classic
angular sweep would need walls split where they cross.

**Plain arithmetic.** The inverse of the distance to a wall is linear in the direction, so comparing
two walls takes a few multiplications and two walls swap places at most once in a quadrant. A
direction is a number from 0 to 4, one unit for each quadrant, made with one division and no
trigonometry. Only the arcs of a lit area use sines and cosines.

**One source for both outputs.** `reaches` finds the direction of a point with a binary search and
checks on which side of that wall the point is. `reachArea` walks the same list and returns a
polygon. Two things differ: the polygon replaces a circle with sides at most 0.1 pixels away from it,
and joins vertices closer than 0.00001 pixels. Point queries use the exact radius.

**No leaks.** The tolerance and its meaning are those of note 0003.

- Every end of a wall is also an obstacle as wide as `EPSILON` on both sides, facing the origin. Where
  walls meet, even at a rounded point of a T-junction, their ranges overlap instead of just touching.
- A wall seen end-on has no width. Its closest end hides what is behind it.
- An origin within `EPSILON` of a wall reaches nothing. A point on a wall is not visible.
- A line is computed from one of its ends and its length. Subtracting products of both ends loses so
  many digits on a line as short as the tolerance that points on it could count as in front of it.
- The edges of the map are 0.000002 pixels outside it, so a wall along an edge comes before the edge.

**What is kept between updates.**

| Result              | Function           | Computed again when                                 |
| ------------------- | ------------------ | --------------------------------------------------- |
| Obstacles           | `prepareObstacles` | Walls or openings change, a door included           |
| Lighting            | `lightScene`       | Obstacles, lights, zones, grid or ambient change    |
| View of a creature  | `lookFrom`         | Obstacles change, or that creature moves or changes |
| Answer about points | `viewPoint`        | Never kept: one search for each creature and light  |

The caller keeps the results: there is no hidden cache. The view of a creature does not depend on
light, so changing a light does not recompute it. A light considers only the walls within its radius.

**Daylight indoors.** Each window or open door with an indoor zone on exactly one side is a row of ordinary sources
(`daylight.ts`), placed in `Lighting.lights` after those of the scene. So points, areas, the server and both screens
use it without knowing about it.

- There is a source near each end of the opening and about one for each square between, at most 32. One in the middle
  would leave dark what a pillar or a jamb hides from it. An exact light from a line would need areas of another kind.
- It reaches 4 squares of bright light and 4 more of dim light, like a torch: a room of common size is bright near the
  window and dim at the back. At twilight the bright part becomes dim and the rest dark.
- Which side is indoors is asked half a square away, in the middle of the square beside the wall. So the edge of a zone can be
  almost half a square off the wall, also between two rooms. Each source asks on its own, as an opening can be longer than a zone.
- Each has a wall of its own 0.01 pixels behind it, so it lights only the indoor side.
- It is where the opening was placed on its wall, not where it was drawn. So it is never behind what closes the gap.

**Areas.** A renderer draws the lit part of `sight`, plus the whole of `darkvision`, in gray where it
is dark. The engine does not intersect these polygons, because masks on the graphics card do it.
Sight without a limit ends at the edges of the map.

**The work is bounded.** A scene within the limits of the schema can still have 1,000 lights that reach 20,000 walls, and took over 40 seconds at
each door, for all the tables of the server. All the bounds count work and not time, so that the same scene always gives the same answer.

- `light-work.ts` adds up, for each source, the walls out of its reach, 80 times those within it, and the corners of zones that
  daylight looks at. Past 20 million, about half a second, **the sources that remain give no light**, in the order of `Lighting.lights`.
- The openings together have 5 million pairs of walls and points beside them to compare, and can add 10,000 joints. Past that **the openings that remain
  stay wall**. Walls that cross each other under a door multiply the joints, so a limit on what is beside one door is not enough.
- At least 6 creatures look, and as many as 150,000 walls allow: 300 with 500 walls. **The others see nothing.**
- Looking for tokens stops after 10 million lights asked, and **the others are not in sight** (note 0030).
- **No limit applies in silence.** `hasTooMuchLight` measures the scene as it is drawn and as the server uses it, after the secret doors became wall.
  It tells if a scene with its tokens can get there, as if every door were open by day, with a fifth to
  spare for the first three. Then `applyCommand` refuses an edit, a token placed or another size
  with `too_much_light`, and the GM reads why. For a scene stored like that, the GM is told when it opens. So opening a door or changing the time of day never takes light away. The changes of a stored one
  are accepted if they add no element. Undoing one that removed some is refused.

These are the steps whose result can grow more than their input. `packages/table/test/hostile-scenes.ts` makes scenes for each, and the test counts what
comes out.

| Step                                  | What grows                              | Bound                                                   |
| ------------------------------------- | --------------------------------------- | ------------------------------------------------------- |
| Secret doors turned into wall         | Walls beside each                       | 50,000 pairs, then the door is a wall as drawn          |
| Openings split by secret doors        | Pieces: openings × secret doors         | 2,000 pieces and a million pairs, then they are wall    |
| Pieces of wall joined for the players | Pairs of walls that touch               | 50 million compared and 500,000 close, then not joined  |
| Openings cut out of the walls         | Joints: the square of the walls beside  | 10,000 joints and 5 million pairs, then they stay wall  |
| Places from which daylight enters     | 32 for each opening                     | The work of the light, with the corners of zones        |
| Reaches and lit areas                 | Sources × walls, and the points of arcs | The work of the light, 20 million                       |
| Views of the creatures                | Creatures × walls                       | 150,000 walls, or 6 creatures                           |
| Tokens in sight                       | Places × (views + lights + zones)       | 10 million                                              |
| Explored cells                        | Sides of areas and zones × rows         | 512 rows and 65,536 cells, two operations for each side |

Zones are only copied. Everything else grows with what the schema limits.

A generated map of 160 × 120 squares with 5,000 walls, 200 lights and 393 openings is at 54% of the limit, and the map of the measurements at 2%.

**Rules that the specification leaves open.**

- A radius includes its edge. A radius of 0 reaches nothing.
- The edge of an indoor zone is indoors. Where a zone crosses itself the even-odd rule applies, and a
  zone without interior changes nothing beside it.
- `viewPoint` always answers for the creature's own position, so its token is visible even when the
  creature is blinded, in the dark or on a wall.
- The party sees a point as the creature that sees it best.

## Measurements

`pnpm --filter @lucerna/engine bench`, on a generated map of exactly 500 wall segments, 10 lights and
5 characters. Intel Xeon at 2.10 GHz with 4 virtual cores, Linux, Node 22.24.0, one thread, 1000 runs
after 200 of warm-up.

| Update                                                             | Median  | p95     | Max      |
| ------------------------------------------------------------------ | ------- | ------- | -------- |
| (a) Everything: obstacles, 10 lights, 5 views                      | 6.39 ms | 7.36 ms | 10.53 ms |
| (b) One token dragged: its view, and whether each token is visible | 0.59 ms | 1.17 ms | 2.12 ms  |

The very first computation in a new process took 32 ms, before the JavaScript engine had compiled
the code.

By day, with 30 windows on the outer walls, everything takes 14.3 ms, 19.9 in the slowest 5%. On the server, as in note 0030, a door then
takes 30 ms, 38 in the slowest 5%, and a move 6 ms.

With the limits above, a door opens in 1.1 s on the scene of 999 lights and 20,000 walls, and in 0.2 to 1.9 s on the other scenes made to be slow,
each at the limits of the schema in another way. The first time takes up to 2.7 s. The memory of the process stays within about 1 GB.

Cutting the openings was the slowest part of (a). `cutOpenings` now discards distant walls early,
which does not change its result.

## Consequences

- An opening does not face the outside through another wall, as an inner door beside an outer wall.

- A zone drawn half a square or more beyond a wall gets no daylight from its openings, and so does a house half a square from another.
- A zone without walls around it stays dark inside by day: only openings let light in.
- There is no timing check in CI, because shared machines are too uneven. Run the benchmark after
  changing the engine.
- The fuzz test compares both outputs with an independent brute-force check, on generated maps and on
  random walls that cross, overlap and touch. Raise its number of seeds when changing `reach.ts`.
- The first computation can miss a frame: do it while the map loads, behind the curtain.
- A renderer that fills a zone that crosses itself must use the even-odd rule too. New ones are refused (note 0024),
  but some can be stored.
- The engine depends on `@lucerna/schema` for types only, so it does not bring zod with it.
