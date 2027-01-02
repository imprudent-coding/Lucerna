import { generateMap } from "@lucerna/engine/mapgen";
import { languageSchema, tableStateSchema, type Grid, type ImageSize } from "@lucerna/schema";
import { provisionalGrid } from "@lucerna/table";
import type { i18n } from "i18next";
import { defaultDistanceUnit } from "../i18n/format.ts";
import type { Sample } from "./gm-backend.ts";
import { drawClearing, drawMapPart, type MapPart } from "./map-images.ts";
import { drawPortrait, type Portrait } from "./portraits.ts";
import { CAMPAIGN_ID, SAMPLE_IMAGE, type StoredImage } from "./sync.ts";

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

const imageId = (name: string) => `${SAMPLE_IMAGE}${name}`;

/** Names are written once, in the language that the visitor reads when the sample starts. */
export function createSample(i18n: i18n): Sample {
  return {
    createTable(tag) {
      const language = languageSchema.parse(tag);
      const t = i18n.getFixedT(language);
      const grid: Grid = { size: SQUARE, offsetX: 0, offsetY: 0 };
      const addScene = (
        id: "inn" | "cave" | "clearing",
        order: number,
        { width, height }: ImageSize,
        sceneGrid = grid,
      ) => ({
        id,
        campaignId: CAMPAIGN_ID,
        name: t(`preview.sample.${id}`),
        order,
        image: { fileId: imageId(id), width, height },
        grid: sceneGrid,
        ambientLight: "day",
      });
      const scenes = [
        addScene("inn", 0, innMap()),
        addScene("cave", 1, caveMap()),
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
      const portraits = Object.entries(PORTRAITS).map(
        async ([name, portrait]): Promise<[string, StoredImage]> => [
          imageId(name),
          { width: 256, height: 256, source: await drawPortrait(portrait) },
        ],
      );
      return new Map<string, StoredImage>([
        [imageId("inn"), { ...sizeOf(inn), source: await drawMapPart(inn) }],
        [imageId("cave"), { ...sizeOf(cave), source: await drawMapPart(cave) }],
        [imageId("clearing"), { ...CLEARING, source: await drawClearing(CLEARING, SQUARE) }],
        ...(await Promise.all(portraits)),
      ]);
    },
  };
}

const sizeOf = ({ width, height }: ImageSize): ImageSize => ({ width, height });

// A generated map has a building on the left and a cave on the right. Each scene shows one of them.
const SIZE = { rows: 18, gridSize: SQUARE, lights: 8 };

function innMap(): MapPart {
  const { scene } = generateMap({ seed: 3, columns: 54, wallSegments: 300, ...SIZE });
  const width = rightOf(scene.zones[0]?.polygon) + SQUARE;
  return { scene, left: 0, width, height: scene.image.height, isUnderground: false };
}

function caveMap(): MapPart {
  const { scene } = generateMap({ seed: 5, columns: 60, ...SIZE });
  // Without the building, and with a square of the yard that is between them.
  const left = rightOf(scene.zones[0]?.polygon) + 2 * SQUARE;
  const width = scene.image.width - left;
  return { scene, left, width, height: scene.image.height, isUnderground: true };
}

const rightOf = (polygon: readonly (readonly [number, number])[] = []) =>
  Math.max(...polygon.map(([x]) => x));
