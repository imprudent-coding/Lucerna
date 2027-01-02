import sharp from "sharp";
import { generateMap } from "../../packages/engine/src/mapgen/index.ts";

export interface ImageFile {
  readonly name: string;
  readonly mimeType: string;
  readonly buffer: Buffer;
}

/** A square of a map, counted from 1 as the interface does. */
export interface Square {
  readonly column: number;
  readonly row: number;
}

export interface TestMap {
  readonly file: ImageFile;
  readonly width: number;
  readonly height: number;
  readonly columns: number;
  readonly rows: number;
  /** Side of a square, in pixels of the image. */
  readonly squareSize: number;
  /** Width of the edge around the squares. */
  readonly border: number;
  /** The walls in the drawing, in squares. */
  readonly walls: readonly (readonly Place[])[];
}

/** In squares, from the corner where the grid starts. */
export type Place = readonly [x: number, y: number];

const USUAL = { columns: 30, rows: 20, wallSegments: 250 };

/**
 * A generated map drawn with its grid. The grid starts after a border, so that nothing falls in the
 * right place if its position is ignored. The name does not say the size: the program has to find it.
 */
export async function createMap(name: string, seed: number, size = USUAL): Promise<TestMap> {
  const { columns, rows } = size;
  const [squareSize, border] = [40, 9];
  const { scene } = generateMap({ seed, ...size, gridSize: squareSize });
  const [inner, across] = [scene.image, scene.image.width + 2 * border];
  const down = inner.height + 2 * border;
  const path = (points: readonly (readonly [number, number])[]) =>
    points.map((point) => point.join(",")).join(" ");
  // Far apart, so that two maps are too.
  const floors = ["#c9bfae", "#7b756c"];
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${across}" height="${down}">
      <rect width="100%" height="100%" fill="#3d3a36"/>
      <svg x="${border}" y="${border}" width="${inner.width}" height="${inner.height}">
        ${scene.zones.map(({ polygon }, i) => `<polygon points="${path(polygon)}" fill="${floors[i % 2]}"/>`).join("")}
        <path fill="none" stroke="#26231f" stroke-width="2" d="${[
          ...Array.from({ length: columns + 1 }, (_, i) => `M${i * squareSize} 0V${inner.height}`),
          ...Array.from({ length: rows + 1 }, (_, i) => `M0 ${i * squareSize}H${inner.width}`),
        ].join("")}"/>
        ${scene.walls.map(({ points }) => `<polyline points="${path(points)}" fill="none" stroke="#14110e" stroke-width="7"/>`).join("")}
      </svg>
    </svg>`;
  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  return {
    file: { name: `${name}.png`, mimeType: "image/png", buffer },
    width: across,
    height: down,
    columns,
    rows,
    squareSize,
    border,
    walls: scene.walls.map(({ points }) =>
      points.map(([x, y]): Place => [x / squareSize, y / squareSize]),
    ),
  };
}

/** A picture of one vivid color, which no generated map has: `hue` is in degrees. */
export async function createTokenPicture(name: string, hue: number): Promise<ImageFile> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">
    <rect width="100%" height="100%" fill="hsl(${hue}, 85%, 45%)"/></svg>`;
  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  return { name: `${name}.png`, mimeType: "image/png", buffer };
}
