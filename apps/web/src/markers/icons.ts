import type { StatusMarker } from "@lucerna/schema";

/** A part of an icon, on a square of 24 whose disc has a radius of 11. Drawn for Lucerna. */
export interface IconPart {
  readonly d: string;
  /** Width of the line. Without it the shape is filled. */
  readonly width?: number;
  /** In the color of the disc, over the parts before. */
  readonly isCut?: boolean;
}

export interface IconDrawing {
  /** Of the disc. */
  readonly color: string;
  readonly parts: readonly IconPart[];
  /** One or two characters over the parts. */
  readonly text?: string;
}

/** What the icon of a marker depends on, from the GM's state or from the view of the players. */
export type Mark =
  | Pick<Extract<StatusMarker, { type: "condition" }>, "type" | "condition">
  | Pick<Extract<StatusMarker, { type: "exhaustion" }>, "type" | "level">
  | Pick<Extract<StatusMarker, { type: "custom" }>, "type" | "name" | "color">
  | { readonly type: "down" | "stable" | "dead" | "concentration" | "wounded" };

export type PlainMark =
  | Extract<Mark, { type: "condition" }>["condition"]
  | Exclude<Mark["type"], "condition" | "exhaustion" | "custom">;

const line = (d: string, width = 2.4): IconPart => ({ d, width });
const shape = (d: string): IconPart => ({ d });
const cut = (part: IconPart): IconPart => ({ ...part, isCut: true });
const dot = (x: number, y: number, radius: number): IconPart =>
  shape(`M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${2 * radius} 0a${radius} ${radius} 0 1 0 ${-2 * radius} 0z`); // prettier-ignore

const ICONS: Record<PlainMark, IconDrawing> = {
  blinded: {
    color: "#c9c2f2",
    parts: [
      line("M4.5 12C7 8.2 9.3 7 12 7s5 1.2 7.5 5C17 15.8 14.7 17 12 17s-5-1.2-7.5-5z", 2),
      dot(12, 12, 2.4),
      line("M6.5 18L17.5 6", 2.6),
    ],
  },
  charmed: {
    color: "#ff9ec7",
    parts: [
      shape("M12 18.8C3.5 13 4.7 6.2 8.7 6.2c1.7 0 2.8 1 3.3 2.3.5-1.3 1.6-2.3 3.3-2.3 4 0 5.2 6.8-3.3 12.6z"), // prettier-ignore
    ],
  },
  deafened: {
    color: "#c9c2f2",
    parts: [shape("M4.8 9.5h3L12 6v12l-4.2-3.5h-3z"), line("M14.8 9.6l4.4 4.8M19.2 9.6l-4.4 4.8")],
  },
  frightened: {
    color: "#d5a5ff",
    parts: [
      dot(8.2, 9.3, 2),
      dot(15.8, 9.3, 2),
      shape("M12 12.8c2 0 3 1.5 3 3.3S14 19.2 12 19.2s-3-1.3-3-3.1 1-3.3 3-3.3z"),
    ],
  },
  grappled: {
    color: "#f3b27a",
    parts: [
      line("M8.3 12V8M11.2 12V6M14.1 12V6.4M17 12V8.3", 2.2),
      line("M5.8 12.6l2.3 2.6", 2.4),
      shape("M7.2 11.5h10.9v3.1a4.8 4.8 0 01-4.8 4.8h-1.2c-2.2 0-3.6-1.1-4.9-3.4z"),
    ],
  },
  incapacitated: {
    color: "#ff9a84",
    parts: [line("M6.3 12h11.4", 4.4)],
  },
  // Half of a person is there, and the rest goes away.
  invisible: {
    color: "#bfe3ee",
    parts: [
      shape("M12 4.5a3.9 3.9 0 000 7.8z"),
      shape("M12 13.3c-4.3 0-7 1.7-7 5.9h7z"),
      dot(14.6, 6.9, 1.1),
      dot(14.6, 10.4, 1.1),
      dot(14.8, 14.8, 1.1),
      dot(17.8, 17.3, 1.1),
      dot(14.2, 18.3, 1.1),
    ],
  },
  paralyzed: {
    color: "#ffe066",
    parts: [shape("M14 3.8L6.2 13h4.5L9.4 20.2 17.8 10.5h-4.9z")],
  },
  petrified: {
    color: "#c4c4bd",
    parts: [
      shape("M7 18.3L4.4 12.5 8 6.3l6.8-.9 4.8 5.4-1.9 7.5z"),
      cut(line("M8 6.3l3.4 5.2-2 6.8M11.4 11.5l8.2-.7", 1.5)),
    ],
  },
  poisoned: {
    color: "#8fdc6a",
    parts: [
      line("M9.3 5h5.4", 2.2),
      shape("M10 5h4v4.3l3.9 7.2c.8 1.5-.1 2.9-1.7 2.9H7.8c-1.6 0-2.5-1.4-1.7-2.9L10 9.3z"),
      cut(dot(10.6, 15.8, 1.3)),
      cut(dot(13.7, 13.7, 1)),
    ],
  },
  prone: {
    color: "#f3b27a",
    parts: [dot(6.6, 11.6, 2.4), line("M10.8 12.8h7.4", 3.6), line("M5 17.2h14", 1.8)],
  },
  restrained: {
    color: "#f3b27a",
    parts: [
      line("M8.7 11V8.7a3.3 3.3 0 016.6 0V11", 2.2),
      shape("M6.3 10.7h11.4v7.6H6.3z"),
      cut(line("M12 13.2v2.6", 1.9)),
    ],
  },
  stunned: {
    color: "#ffe066",
    parts: [
      line("M12.2 12.6c-.9.3-1.5-1.2-.3-1.9 1.7-.9 3.6.8 3.2 2.7-.6 2.7-3.9 3.6-6.1 2C6.1 13.2 6.8 8.7 10 7c3.7-1.9 7.7.2 8.6 4", 2.1), // prettier-ignore
    ],
  },
  unconscious: {
    color: "#8fb8ff",
    parts: [line("M6 6.3h6.2L6 13.8h6.2", 2.4), line("M14.2 13h4.2l-4.2 5h4.2", 2)],
  },
  down: {
    color: "#ff6b5e",
    parts: [line("M3.8 12.6h3.7L9.7 7l3.8 10.2 2.4-4.6h4.3", 2.5)],
  },
  stable: {
    color: "#7fe0c3",
    parts: [shape("M9.9 5.3h4.2v4.6h4.6v4.2h-4.6v4.6H9.9v-4.6H5.3V9.9h4.6z")],
  },
  dead: {
    color: "#f4ecdf",
    parts: [
      shape("M12 4.3c-4.3 0-7.2 2.8-7.2 6.7 0 2.4 1.2 4 2.8 5v3.3h8.8V16c1.6-1 2.8-2.6 2.8-5 0-3.9-2.9-6.7-7.2-6.7z"), // prettier-ignore
      cut(dot(9, 11.3, 2)),
      cut(dot(15, 11.3, 2)),
      cut(line("M10.6 19.5v-2.3M13.4 19.5v-2.3", 1.2)),
    ],
  },
  concentration: {
    color: "#7cc8ff",
    parts: [line("M12 5.7a6.3 6.3 0 110 12.6 6.3 6.3 0 010-12.6z", 2.2), dot(12, 12, 2.6)],
  },
  wounded: {
    color: "#ff9a84",
    parts: [line("M8.4 6.3L6.3 16.7M13.2 5.5L10.8 18.5M17.7 7.3L15.6 17.7", 2.3)],
  },
};

/** A battery that runs out, with the level. */
const EXHAUSTION: IconDrawing = {
  color: "#f0c8a0",
  parts: [line("M5 6.2h12.4v11.6H5z", 1.9), line("M19.7 10.3v3.4", 2.2)],
};

const firstLetters = (name: string) => [...name.trim()].slice(0, 2).join("").toLocaleUpperCase();

export function drawingOf(mark: Mark): IconDrawing {
  switch (mark.type) {
    case "condition":
      return ICONS[mark.condition];
    case "exhaustion":
      return { ...EXHAUSTION, text: String(mark.level) };
    case "custom":
      return { color: mark.color, parts: [], text: firstLetters(mark.name) };
    default:
      return ICONS[mark.type];
  }
}

const INK = "#15120f";
const PAPER = "#f4ecdf";

/** What is read on a disc of this color, as `#rrggbb`: the GM can choose a dark one. */
export function inkOn(color: string): string {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255); // prettier-ignore
  const light = 0.2126 * red ** 2.2 + 0.7152 * green ** 2.2 + 0.0722 * blue ** 2.2;
  return light > 0.18 ? INK : PAPER;
}

/** Where the text goes, and how high it is. A battery has less room, and a little to the left. */
export const textPlace = ({ parts, text = "" }: IconDrawing) =>
  parts.length > 0 ? { x: 11.2, size: 10 } : { x: 12, size: text.length > 1 ? 10.5 : 13 };

/** For those that only the GM sees: a dark disc with a dashed border, the other way round. */
export const PRIVATE_DASH = [3.4, 2.36] as const;
