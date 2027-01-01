import type { z } from "zod";

/** Errors reported for one file. The others are only signalled by `truncated`. */
export const MAX_ERRORS = 100;
/** Text copied from the file into an error is cut to this length. */
export const MAX_ERROR_TEXT = 100;

type None = Record<string, never>;

/** Parameters of each error code. Codes are stable: the interface translates them. */
export interface SceneErrorParams {
  not_an_object: None;
  wrong_format: { expected: string };
  unsupported_version: { supported: number; received: number };
  missing_field: None;
  /** `expected` is `number`, `integer`, `string`, `object`, `array` or `point`. */
  wrong_type: { expected: string };
  /** A text, or another constant, that is not one of those allowed. */
  invalid_value: { allowed: string[] };
  /** `of` tells what is measured: a number, the length of a text or how many items there are. */
  out_of_range: { of: "value" | "length" | "count" | "total_points"; min?: number; max?: number };
  unknown_key: { key: string };
  duplicate_id: { id: string };
  point_outside_image: { width: number; height: number };
  degenerate_geometry: None;
  bad_color: None;
  aspect_ratio_mismatch: {
    expectedWidth: number;
    expectedHeight: number;
    width: number;
    height: number;
  };
}

export type SceneErrorCode = keyof SceneErrorParams;
export type Path = (string | number)[];

export type SceneError = {
  [Code in SceneErrorCode]: { code: Code; path: Path; params: SceneErrorParams[Code] };
}[SceneErrorCode];

export class ErrorList {
  readonly #errors: SceneError[] = [];

  add<Code extends SceneErrorCode>(code: Code, path: Path, params: SceneErrorParams[Code]): void {
    this.#errors.push({ code, path, params } as SceneError);
  }

  get empty(): boolean {
    return this.#errors.length === 0;
  }

  /** True when the result will be truncated, so that looking further is useless. */
  get full(): boolean {
    return this.#errors.length > MAX_ERRORS;
  }

  result(): { ok: false; errors: SceneError[]; truncated: boolean } {
    return { ok: false, errors: this.#errors.slice(0, MAX_ERRORS), truncated: this.full };
  }

  /** Adds what zod found in `input`, which is at `base` in the file. */
  addIssues(issues: z.core.$ZodIssue[], input: unknown, base: Path): void {
    for (const issue of issues) {
      if (this.full) return;
      this.#addIssue(issue, input, base);
    }
  }

  #addIssue(issue: z.core.$ZodIssue, input: unknown, base: Path): void {
    const inner = issue.path as Path;
    const path = [...base, ...inner];
    const value = valueAt(input, inner);

    if (value === undefined) return this.add("missing_field", path, {});
    if (issue.message === "degenerate_geometry") return this.add(issue.message, path, {});
    if (issue.message === "bad_color") return this.add(issue.message, path, {});
    if (issue.message === "wrong_type") return this.add(issue.message, path, { expected: "point" });

    switch (issue.code) {
      case "invalid_type":
        return this.add("wrong_type", path, {
          expected: issue.expected === "int" ? "integer" : issue.expected,
        });
      case "too_small":
        return this.add("out_of_range", path, {
          of: measured(issue.origin),
          min: Number(issue.minimum),
        });
      case "too_big":
        return this.add("out_of_range", path, {
          of: measured(issue.origin),
          max: Number(issue.maximum),
        });
      case "unrecognized_keys":
        for (const key of issue.keys) {
          if (this.full) return;
          this.add("unknown_key", [...path, cut(key)], { key: cut(key) });
        }
        return;
      case "invalid_value":
        return this.#addInvalidValue(path, value, issue.values);
      case "invalid_union":
        // The only unions are discriminated, and the issue is on the discriminator.
        return this.#addInvalidValue(path, value, "options" in issue ? issue.options : []);
      default:
        throw new Error(`Unexpected issue from a scene schema: ${issue.code}`);
    }
  }

  #addInvalidValue(path: Path, value: unknown, allowed: readonly unknown[]): void {
    const expected = typeof allowed[0];
    if (typeof value === expected)
      this.add("invalid_value", path, { allowed: allowed.map(String) });
    else this.add("wrong_type", path, { expected });
  }
}

export function cut(text: string): string {
  return text.slice(0, MAX_ERROR_TEXT);
}

function measured(origin: string): "value" | "length" | "count" {
  if (origin === "string") return "length";
  return origin === "array" ? "count" : "value";
}

function valueAt(input: unknown, path: Path): unknown {
  return path.reduce<unknown>(
    (value, key) => (value as Record<string | number, unknown> | undefined)?.[key],
    input,
  );
}
