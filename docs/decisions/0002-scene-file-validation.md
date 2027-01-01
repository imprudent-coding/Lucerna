# 0002: Validation of scene files

## Context

A `vtt-scene` file comes from a Claude chat, so it is untrusted and often slightly wrong. The GM
needs to know everything that is wrong with it, in their own language. The same rules serve the
browser, the server and the detection skill.

## Decision

**Library.** zod 4 (MIT). Types are derived from the schemas, it runs in the browser and on the
server, and it exports JSON Schema without another dependency. ajv (MIT) is used only in tests.

**One way in.** `parseVttScene` reads unknown input. It validates one element at a time, so that a
mistake in one wall does not hide a duplicate id or a point outside the image elsewhere, and it
stops after 100 errors. The schema of the whole file is not exported, because alone it would skip
the rules below that JSON Schema cannot express.

**Strictness.** Unknown keys are errors: a misspelled `colour` must not be lost silently. Numbers
are never read from text. NaN and infinities are `wrong_type`. Limits on counts, lengths,
coordinates and radii are constants in `limits.ts`, and list sizes are checked before the content.

**Required and optional fields.**

| Field                                             | If missing                                                   |
| ------------------------------------------------- | ------------------------------------------------------------ |
| `format`, `version`, `image`, `grid`, `grid.size` | Error                                                        |
| `grid.offsetX`, `grid.offsetY`                    | 0                                                            |
| `walls`, `openings`, `lights`, `zones`            | Empty list                                                   |
| `id` and the geometry of an element, `type`       | Error                                                        |
| `state` of a `door`                               | Error: guessing would let light through, or stop it          |
| `state` of a `secret_door`                        | `closed`                                                     |
| `bright`, `dim`                                   | Error                                                        |
| `color`                                           | `#ffffff`                                                    |
| `note`, `confidence`                              | Stay absent; without a confidence the element is not flagged |

`note` and `confidence` belong to walls, openings, lights and zones, not to the grid or the image.
The ambient light is not in the file: the GM sets it on the scene.

**Secret doors.** A secret door always blocks, so `closed` is its only state. The GM reveals it by
turning it into a `door`. A `window` has no state: the key is rejected. Openings are a union on
`type`, so the compiler rejects the other combinations too.

**Error codes.** An error is `{ code, path, params }`, without any sentence. Codes are stable, and
`SceneErrorParams` in `errors.ts` gives the parameters of each one.

| Code                                         | Meaning                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| `not_an_object`                              | The file is not a JSON object                                            |
| `wrong_format`                               | `format` is missing or is not `vtt-scene`; nothing else is checked       |
| `unsupported_version`                        | Another version number; nothing else is checked                          |
| `missing_field`, `wrong_type`, `unknown_key` | Structure                                                                |
| `invalid_value`                              | A text that is not one of those allowed, such as an unknown opening type |
| `out_of_range`                               | A number, a text length or a count beyond its limits                     |
| `duplicate_id`                               | Ids are unique across all the lists                                      |
| `point_outside_image`                        | The edges of the image are inside                                        |
| `degenerate_geometry`                        | Wall or opening of zero length; zone with fewer than 3 points or no area |
| `bad_color`                                  | Not `#rrggbb`                                                            |
| `aspect_ratio_mismatch`                      | Only from `rescaleScene`: the image is not the one analyzed              |

**Review.** A valid file comes with the elements to check: `low_confidence`, below 0.8, and
`opening_not_on_wall`. An opening is on a wall when walls run along its whole length within 2
pixels, also across a corner point or two aligned walls. Two pixels absorb the imprecision of
coordinates read from an image and are less than the thickness of a drawn wall.

**Rescaling.** `rescaleScene` accepts a difference of 1% between the aspect ratios, which comes
from rounding a reduced image to whole pixels. Each axis has its own factor, so points on the edge
stay on the edge. The grid stays square, with the mean of the two.

**JSON Schema.** `packages/schema/json/vtt-scene.v1.schema.json` is generated by
`pnpm --filter @lucerna/schema generate`, and a test fails when it is out of date. It does
not contain these rules, which only `parseVttScene` checks:

- ids unique across the file;
- points inside the image; negative coordinates pass the JSON Schema too;
- length of walls and openings, area of zones;
- total number of points in the file (50,000);
- openings on a wall, and the review threshold.

## Consequences

- The skill must validate with `parseVttScene`, not with the JSON Schema alone.
- A wall can repeat a point, and a zone can cross itself: consumers must cope with both.
- Changing a code, a default or a limit changes the contract with the interface and the skill. A
  change that makes a valid file invalid needs a new version of the format.
- Another grid type becomes a union in `grid.ts`.
