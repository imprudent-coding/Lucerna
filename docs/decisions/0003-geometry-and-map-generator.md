# 0003: Geometry and map generator

## Context

Light and vision are computed from walls drawn by hand or detected in an image, so their ends are
rarely exact. One wrong answer where two walls meet shows as a ray of light through a corner. The
engine must handle 10 lights and 5 characters against 500 wall segments in under 16 ms, and needs
maps of that size that raise no rights issues.

## Decision

**One tolerance, as a distance.** Things within `EPSILON`, 0.000001 pixels, touch. It is always
compared with a distance in pixels, never with a raw cross product, so its meaning does not change
with the length of a wall. It is well above the rounding error for images up to tens of thousands
of pixels, and far below anything visible.

**Doubts are resolved by blocking.** Segments include their ends. A ray that passes within the
tolerance of a wall is blocked, an origin on a wall is blocked in every direction, and the boundary
of a polygon is inside it.

**Light cannot leak at a shared vertex.** For each end of a wall, `raySegmentDistance` computes on
which side of the ray it lies. Two walls with the same vertex compute exactly the same number for
it. Whatever that number is, a ray that passes between the two other ends finds at least one wall
with its ends on opposite sides, or touching the ray. This needs vertices with identical
coordinates, so the code that splits walls copies points and does not recompute them.

**Openings have their own tolerance**, `OPENING_TOLERANCE`, 2 pixels, because they correct the
drawing and not the arithmetic. It is the value `packages/schema` uses to decide whether an opening
lies on a wall. The ends of an opening move to the closest wall vertex within that distance, or else
onto the closest wall.

**Cutting never opens a gap.** A removed stretch of wall is not always exactly under the opening,
for example when the opening passes beside a corner. Short segments then join to the opening the two
ends of the stretch and every wall that touched it. The stretch, the joints and the opening form a
closed outline, so a ray that crossed the stretch meets a joint or the opening. Walls are never bent
to reach an opening, because others may be attached to them.

**Data layout.** A `Point` is an `[x, y]` tuple, as in the scene file, so no conversion is needed. A
`Segment` is a flat object of four numbers, and `raySegmentDistance` takes and returns plain
numbers, so the inner loop allocates nothing. In a rough measurement, one ray against 527 segments
took about 3 microseconds. Typed arrays would make the code harder to read and can be added inside
the vision engine if measurements ask for them.

**Map generator.** It is in `@lucerna/engine/mapgen`, which the main entry never imports.

- A building takes the wall segments it needs and the cave outline takes all the others, so the
  requested number is always exact. If they do not fit, the generator throws an error.
- It uses its own random numbers (Mulberry32), and only arithmetic and square roots, which
  JavaScript defines exactly. A test compares a hash of one map, to notice a platform that differs.
- The scene type is written by hand in `mapgen/scene.ts`, because the schema does not exist yet.

## Consequences

- To look past a corner, the vision engine must aim beside the vertex by more than `EPSILON`. A ray
  aimed at the vertex stops there.
- Gaps wider than `EPSILON` in the walls are real gaps, and light passes. Closing those of a few
  pixels is the job of the editor and the import.
- An opening drawn across a real corner does not cut the wall beyond it.
- Changing the generator changes every map: the hash in the test must be updated on purpose.
- When `@lucerna/schema` defines the scene, its type should replace the one in the generator.
