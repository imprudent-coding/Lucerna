import { z } from "zod";
import { cut, ErrorList, type Path, type SceneError } from "./errors.ts";
import { lightSchema, openingSchema, wallSchema, zoneSchema, type Point } from "./geometry.ts";
import {
  MAX_LIGHTS,
  MAX_OPENINGS,
  MAX_POINTS,
  MAX_TOTAL_POINTS,
  MAX_WALLS,
  MAX_ZONES,
} from "./limits.ts";
import { isOnWall, listSegments } from "./opening-on-wall.ts";
import {
  imageSizeSchema,
  SCENE_FORMAT,
  SCENE_VERSION,
  vttSceneSchema,
  type ImageSize,
  type VttScene,
} from "./vtt-scene.ts";

/** Elements with a confidence below this value are returned for review. */
export const REVIEW_CONFIDENCE = 0.8;

export type ElementKind = "wall" | "opening" | "light" | "zone";

/** An element the GM should check. One element can appear once for each reason. */
export type ReviewItem =
  | { reason: "low_confidence"; kind: ElementKind; id: string; confidence: number }
  | { reason: "opening_not_on_wall"; kind: "opening"; id: string };

export type ParseResult =
  | { ok: true; scene: VttScene; review: ReviewItem[] }
  /** `truncated` tells that there are more errors than those listed. */
  | { ok: false; errors: SceneError[]; truncated: boolean };

type RawObject = Record<string, unknown>;

/** The file without the content of its lists, which are read one element at a time. */
const headerSchema = vttSceneSchema.extend({
  walls: z.unknown().optional(),
  openings: z.unknown().optional(),
  lights: z.unknown().optional(),
  zones: z.unknown().optional(),
});

/** Reads a `vtt-scene` file, already decoded from JSON. It never throws on bad input. */
export function parseVttScene(input: unknown): ParseResult {
  const errors = new ErrorList();

  if (!isObject(input)) {
    errors.add("not_an_object", [], {});
    return errors.result();
  }
  // With another format or version the other errors would be meaningless.
  if (input.format !== SCENE_FORMAT) {
    errors.add("wrong_format", ["format"], { expected: SCENE_FORMAT });
    return errors.result();
  }
  if (typeof input.version === "number" && input.version !== SCENE_VERSION) {
    errors.add("unsupported_version", ["version"], {
      supported: SCENE_VERSION,
      received: input.version,
    });
    return errors.result();
  }

  const header = headerSchema.safeParse(input);
  if (!header.success) errors.addIssues(header.error.issues, input, []);

  const reader = new ElementReader(input, errors);
  const walls = reader.read("walls", wallSchema, MAX_WALLS, (wall) => listPoints("points", wall));
  const openings = reader.read("openings", openingSchema, MAX_OPENINGS, ({ from, to }) => [
    [["from"], from],
    [["to"], to],
  ]);
  const lights = reader.read("lights", lightSchema, MAX_LIGHTS, ({ position }) => [
    [["position"], position],
  ]);
  const zones = reader.read("zones", zoneSchema, MAX_ZONES, (zone) => listPoints("polygon", zone));

  if (!header.success || !errors.empty) return errors.result();

  const scene: VttScene = { ...header.data, walls, openings, lights, zones };
  return { ok: true, scene, review: findReviewItems(scene) };
}

type LocatedPoint = [path: Path, point: Point];

function listPoints<Key extends string>(key: Key, element: Record<Key, Point[]>): LocatedPoint[] {
  return element[key].map((point, index) => [[key, index], point]);
}

class ElementReader {
  readonly #input: RawObject;
  readonly #errors: ErrorList;
  readonly #image: ImageSize | undefined;
  readonly #ids = new Set<string>();
  #totalPoints = 0;

  constructor(input: RawObject, errors: ErrorList) {
    this.#input = input;
    this.#errors = errors;
    this.#image = imageSizeSchema.safeParse(input.image).data;
  }

  /** Returns the valid elements of a list. Sizes are checked first, to bound the work. */
  read<Element>(
    list: "walls" | "openings" | "lights" | "zones",
    schema: z.ZodType<Element>,
    max: number,
    pointsOf: (element: Element) => LocatedPoint[],
  ): Element[] {
    const raw = this.#input[list];
    const elements: Element[] = [];
    if (raw === undefined) return elements;
    if (!Array.isArray(raw)) {
      this.#errors.add("wrong_type", [list], { expected: "array" });
      return elements;
    }
    if (raw.length > max) {
      this.#errors.add("out_of_range", [list], { of: "count", max });
      return elements;
    }

    for (const [index, item] of raw.entries() as ArrayIterator<[number, unknown]>) {
      if (this.#errors.full) break;
      const path = [list, index];
      this.#checkId(item, path);
      if (!this.#checkPointCount(item, path)) continue;

      const result = schema.safeParse(item);
      if (result.success) {
        this.#checkInsideImage(pointsOf(result.data), path);
        elements.push(result.data);
      } else {
        this.#errors.addIssues(result.error.issues, item, path);
      }
    }
    return elements;
  }

  #checkId(item: unknown, path: Path): void {
    if (!isObject(item) || typeof item.id !== "string") return;
    if (this.#ids.has(item.id)) {
      this.#errors.add("duplicate_id", [...path, "id"], { id: cut(item.id) });
    }
    this.#ids.add(item.id);
  }

  #checkPointCount(item: unknown, path: Path): boolean {
    if (!isObject(item)) return true;
    for (const key of ["points", "polygon"]) {
      const points = item[key];
      if (!Array.isArray(points)) continue;
      if (points.length > MAX_POINTS) {
        this.#errors.add("out_of_range", [...path, key], { of: "count", max: MAX_POINTS });
        return false;
      }
      const before = this.#totalPoints;
      this.#totalPoints += points.length;
      if (this.#totalPoints > MAX_TOTAL_POINTS) {
        // Reported once, where the limit is crossed.
        if (before <= MAX_TOTAL_POINTS) {
          this.#errors.add("out_of_range", [...path, key], {
            of: "total_points",
            max: MAX_TOTAL_POINTS,
          });
        }
        return false;
      }
    }
    return true;
  }

  #checkInsideImage(points: LocatedPoint[], path: Path): void {
    if (!this.#image) return;
    const { width, height } = this.#image;
    for (const [inner, [x, y]] of points) {
      if (this.#errors.full) return;
      if (x < 0 || y < 0 || x > width || y > height) {
        this.#errors.add("point_outside_image", [...path, ...inner], { width, height });
      }
    }
  }
}

function findReviewItems(scene: VttScene): ReviewItem[] {
  const review: ReviewItem[] = [];
  const addUncertain = (
    kind: ElementKind,
    elements: { id: string; confidence?: number | undefined }[],
  ) => {
    for (const { id, confidence } of elements) {
      if (confidence !== undefined && confidence < REVIEW_CONFIDENCE) {
        review.push({ reason: "low_confidence", kind, id, confidence });
      }
    }
  };
  addUncertain("wall", scene.walls);
  addUncertain("opening", scene.openings);
  addUncertain("light", scene.lights);
  addUncertain("zone", scene.zones);

  const segments = listSegments(scene.walls);
  for (const opening of scene.openings) {
    if (!isOnWall(opening, segments)) {
      review.push({ reason: "opening_not_on_wall", kind: "opening", id: opening.id });
    }
  }
  return review;
}

function isObject(value: unknown): value is RawObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
