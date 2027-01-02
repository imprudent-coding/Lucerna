import { generateMap } from "@lucerna/engine/mapgen";
import {
  languageSchema,
  tableStateSchema,
  type AmbientLight,
  type Grid,
  type ImageSize,
  type Point,
  type Scene,
} from "@lucerna/schema";
import { provisionalGrid } from "@lucerna/table";
import type { i18n } from "i18next";
import { defaultDistanceUnit } from "../i18n/format.ts";
import type { Sample } from "./gm-backend.ts";
import { drawClearing, drawMapPart, type MapPart } from "./map-images.ts";
import { drawPortrait, type Portrait } from "./portraits.ts";
import { CAMPAIGN_ID, type StoredImage } from "./sync.ts";

const SQUARE = 70;
const CLEARING: ImageSize = { width: 2100, height: 1400 };

const PORTRAITS = {
  mira: { background: "#5d8a5a", skin: "#e0b58c", color: "#2f5a3a", head: "hood" },
  wolf: { background: "#5d8a5a", skin: "#8d8f94", color: "#5f6268", head: "ears" },
  tobin: { background: "#4f74a8", skin: "#c98f63", color: "#293f7a", head: "hat" },
  sela: { background: "#a8824f", skin: "#8a5a3c", color: "#7a2c24", head: "hair" },
  goblin: { background: "#8a8f3c", skin: "#7f9a4a", color: "#4a5a26", head: "ears" },
  ogre: { background: "#8f4f3c", skin: "#b08a6a", color: "#5a3626", head: "horns" },
  shade: { background: "#5a4a7a", skin: "#a9a3bd", color: "#2a2338", head: "hood" },
} as const satisfies Record<string, Portrait>;

/** `inn` and `cave` are the squares where each one stands, from 0. */
const CREATURES = [
  { id: "mira", kind: "character", size: 1, portrait: "mira", inn: [3, 4], hitPoints: 24 },
  { id: "tobin", kind: "character", size: 1, portrait: "tobin", inn: [4, 5], hitPoints: 18 },
  { id: "sela", kind: "character", size: 1, portrait: "sela", inn: [3, 6], hitPoints: 31 },
  { id: "goblin1", kind: "monster", size: 1, portrait: "goblin", cave: [6, 5], hitPoints: 7 },
  { id: "goblin2", kind: "monster", size: 1, portrait: "goblin", cave: [9, 9], hitPoints: 7 },
  { id: "ogre", kind: "monster", size: 2, portrait: "ogre", cave: [14, 8], hitPoints: 59 },
  { id: "shade", kind: "monster", size: 1, portrait: "shade", inn: [12, 4], hitPoints: 16 },
] as const;

const TORCH = { bright: 4, dim: 4, color: "#ffb066" };
const CANDLE = { bright: 1, dim: 1, color: "#ffb066" };
const LANTERN = { bright: 6, dim: 6, color: "#ffe2b0" };
const MAGIC = { bright: 4, dim: 4, color: "#b0d8ff" };
type Lights = readonly (typeof TORCH & { readonly at: Point })[];

/** In squares of each scene. By the doors, so that opening one is seen at once. */
const INN_LIGHTS: Lights = [
  { at: [3.5, 2.5], ...TORCH },
  { at: [12.5, 3.5], ...TORCH },
  { at: [22.5, 6.5], ...CANDLE },
  { at: [26.5, 2.5], ...MAGIC },
  { at: [8.5, 9.5], ...TORCH },
  { at: [20.5, 14.5], ...LANTERN },
];
const CAVE_LIGHTS: Lights = [
  { at: [7.5, 4.5], ...TORCH },
  { at: [16.5, 12.5], ...LANTERN },
  { at: [19.5, 4.5], ...MAGIC },
];

/** The same picture always has the same id. A screen that is still open keeps those it knows. */
async function idOfImage(name: string, source: Blob): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", await source.arrayBuffer()));
  const digits = Array.from(hash.subarray(0, 8), (byte) => byte.toString(16).padStart(2, "0"));
  return `sample-${name}-${digits.join("")}`;
}

/** Names are written once, in the language that the visitor reads when the sample starts. */
export function createSample(i18n: i18n): Sample {
  return {
    createTable(tag, images) {
      const imageId = (name: string) => {
        const id = [...images.keys()].find((id) => id.startsWith(`sample-${name}-`));
        if (id === undefined) throw new Error(`The sample has no image for ${name}`);
        return id;
      };
      const language = languageSchema.parse(tag);
      const t = i18n.getFixedT(language);
      const grid: Grid = { size: SQUARE, offsetX: 0, offsetY: 0 };
      const addScene = (
        id: "inn" | "cave" | "clearing",
        order: number,
        { width, height }: ImageSize,
        sceneGrid = grid,
        drawn: Partial<Elements> & { ambientLight: AmbientLight } = { ambientLight: "day" },
      ) => ({
        id,
        campaignId: CAMPAIGN_ID,
        name: t(`preview.sample.${id}`),
        order,
        image: { fileId: imageId(id), width, height },
        grid: sceneGrid,
        ...drawn,
      });
      const [inn, cave] = [innMap(), caveMap()];
      const scenes = [
        addScene("inn", 0, inn, grid, { ...elementsOf(inn, INN_LIGHTS), ambientLight: "night" }),
        addScene("cave", 1, cave, grid, { ...elementsOf(cave, CAVE_LIGHTS), ambientLight: "day" }),
        addScene("clearing", 2, CLEARING, provisionalGrid(CLEARING)),
      ];
      const state = tableStateSchema.parse({
        campaign: {
          id: CAMPAIGN_ID,
          ownerId: "gm",
          name: t("preview.sample.campaign"),
          distanceUnit: defaultDistanceUnit(language),
        },
        otherGeneralTips: [],
        session: {
          id: "session",
          campaignId: CAMPAIGN_ID,
          sceneId: "inn",
          curtain: { lowered: false },
          playersScreenLanguage: language,
        },
        scene: scenes[0],
        scenes,
        creatures: CREATURES.map(({ id, kind, size, portrait, hitPoints }) => ({
          id,
          campaignId: CAMPAIGN_ID,
          kind,
          name: t(`preview.sample.${id}`),
          armorClass: 13,
          speed: 6,
          size,
          hitPoints: { current: hitPoints, max: hitPoints },
          appearances: [
            { id: "usual", name: t("preview.sample.usual"), imageId: imageId(portrait) },
            ...(id === "mira"
              ? [{ id: "wolf", name: t("preview.sample.wolf"), imageId: imageId("wolf") }]
              : []),
          ],
          defaultAppearanceId: "usual",
          activeAppearanceId: "usual",
        })),
        tokens: CREATURES.map(({ id, size, ...places }) => {
          const [sceneId, [column, row]] =
            "inn" in places ? (["inn", places.inn] as const) : (["cave", places.cave] as const);
          const center = (square: number) => (square + size / 2) * SQUARE;
          return {
            id: `${id}-token`,
            sceneId,
            creatureId: id,
            position: [center(column), center(row)],
            size,
            hidden: id === "shade",
          };
        }),
        monsterTemplates: [],
        explorations: [],
      });
      // `scene` is one of `scenes`, as `applyCommand` keeps it.
      return { ...state, scene: state.scenes[0] };
    },

    async drawImages() {
      const inn = innMap();
      const cave = caveMap();
      const drawn: readonly (readonly [string, ImageSize, Promise<Blob>])[] = [
        ["inn", sizeOf(inn), drawMapPart(inn)],
        ["cave", sizeOf(cave), drawMapPart(cave)],
        ["clearing", CLEARING, drawClearing(CLEARING, SQUARE)],
        ...Object.entries(PORTRAITS).map(
          ([name, portrait]) =>
            [name, { width: 256, height: 256 }, drawPortrait(portrait)] as const,
        ),
      ];
      const images = drawn.map(async ([name, size, drawing]): Promise<[string, StoredImage]> => {
        const source = await drawing;
        return [await idOfImage(name, source), { ...size, source }];
      });
      return new Map(await Promise.all(images));
    },
  };
}

type Elements = Pick<Scene, "walls" | "openings" | "lights" | "zones">;

/** What is drawn in a part of a map, in pixels of the part. */
function elementsOf({ scene, left, width }: MapPart, lights: Lights): Elements {
  const move = ([x, y]: Point): Point => [x - left, y];
  const isInside = (...points: Point[]) => points.every(([x]) => x >= left && x <= left + width);
  return {
    walls: scene.walls
      .filter(({ points }) => isInside(...points))
      .map(({ id, points }) => ({ id, points: points.map(move) })),
    openings: scene.openings
      .filter(({ from, to }) => isInside(from, to))
      .map((opening) => ({ ...opening, from: move(opening.from), to: move(opening.to) })),
    lights: lights.map(({ at: [x, y], ...look }, index) => ({
      id: `l${index + 1}`,
      position: [x * SQUARE, y * SQUARE],
      ...look,
    })),
    zones: scene.zones
      .filter(({ polygon }) => isInside(...polygon))
      .map(({ id, type, polygon }) => ({ id, type, polygon: polygon.map(move) })),
  };
}

const sizeOf = ({ width, height }: ImageSize): ImageSize => ({ width, height });

// A generated map has a building on the left and a cave on the right. Each scene shows one of them.
const SIZE = { rows: 18, gridSize: SQUARE, lights: 0 };

function innMap(): MapPart {
  const { scene } = generateMap({ seed: 3, columns: 54, wallSegments: 300, ...SIZE });
  const width = rightOf(scene.zones[0]?.polygon) + SQUARE;
  return { scene, left: 0, width, height: scene.image.height, isUnderground: false };
}

function caveMap(): MapPart {
  const { scene } = generateMap({ seed: 5, columns: 60, wallSegments: 170, ...SIZE });
  // Without the building, and with a square of the yard that is between them.
  const left = rightOf(scene.zones[0]?.polygon) + 2 * SQUARE;
  const width = scene.image.width - left;
  return { scene, left, width, height: scene.image.height, isUnderground: true };
}

const rightOf = (polygon: readonly (readonly [number, number])[] = []) =>
  Math.max(...polygon.map(([x]) => x));
