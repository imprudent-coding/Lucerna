import type { Point } from "@lucerna/engine";
import type { Creature, Grid, PlayersView, Scene, TableState, Token } from "@lucerna/schema";
import { hasProvisionalGrid } from "@lucerna/table";
import type { ImageSource, MapModel, MapToken } from "../rendering/map-view.ts";
import type { LitScene } from "./scene-light.ts";

type FindImage = (fileId: string) => ImageSource | undefined;

/** Null for the initials. */
const pictureOf = (fileId: string | undefined, findImage: FindImage): ImageSource | null =>
  (fileId === undefined ? undefined : findImage(fileId)) ?? null;

const COLORS = { character: "#e9b45c", monster: "#ef8fa9" } as const;

/** A token of a scene with what the GM needs of its creature. */
export interface SceneToken {
  readonly id: string;
  readonly creature: Creature;
  readonly position: Point;
  /** In squares, with the active appearance. */
  readonly size: number;
  readonly isHidden: boolean;
}

/** `positions` replaces those of the tokens that are moving and wait for an answer. */
export function listSceneTokens(
  { tokens, creatures }: TableState,
  sceneId: string,
  positions: ReadonlyMap<string, Point>,
): SceneToken[] {
  const byId = new Map(creatures.map((creature) => [creature.id, creature]));
  return tokens.flatMap((token: Token) => {
    const creature = byId.get(token.creatureId);
    if (token.sceneId !== sceneId || !creature) return [];
    const { appearances, activeAppearanceId } = creature;
    const appearance = appearances.find(({ id }) => id === activeAppearanceId);
    return {
      id: token.id,
      creature,
      position: positions.get(token.id) ?? token.position,
      size: appearance?.size ?? token.size,
      isHidden: token.hidden,
    };
  });
}

/** Only for the GM: `SceneMap` computes the light from `litScene`. */
export interface SceneModel extends MapModel {
  readonly litScene?: LitScene;
}

/**
 * Null if the image of the scene is missing. The light follows `scene`, which can be a provisional
 * one, with a change that is not saved yet.
 */
export function toGmMapModel(
  scene: Scene,
  tokens: readonly SceneToken[],
  findImage: FindImage,
  {
    selectedIds,
    hasFocus,
    isMovable,
    hasGrid,
    unseenIds,
  }: {
    selectedIds: readonly string[];
    hasFocus: boolean;
    isMovable: boolean;
    hasGrid: boolean;
    /** Those that the players do not see now. */
    unseenIds: ReadonlySet<string>;
  },
): SceneModel | null {
  const model = toModel(
    scene,
    findImage,
    tokens.map(({ id, creature, position, size, isHidden }) => ({
      id,
      position,
      size,
      image: pictureOf(
        creature.appearances.find((look) => look.id === creature.activeAppearanceId)?.imageId,
        findImage,
      ),
      name: creature.name,
      color: COLORS[creature.kind],
      isDraggable: isMovable,
      isSelected: selectedIds.includes(id),
      isFocused: selectedIds.includes(id) && hasFocus,
      isHidden,
      isUnseen: unseenIds.has(id),
    })),
    hasGrid,
  );
  return model && { ...model, litScene: scene };
}

type TableView = Extract<PlayersView, { stage: "table" }>;

/** Only from the view of the players. Null without a scene, or if its image is missing. */
export function toPlayersMapModel(
  { scene, creatures }: TableView,
  findImage: FindImage,
): MapModel | null {
  if (!scene) return null;
  const byId = new Map(creatures.map((creature) => [creature.id, creature]));
  const model = toModel(
    scene,
    findImage,
    scene.tokens.flatMap(({ id, creatureId, position, size }) => {
      const creature = byId.get(creatureId);
      if (!creature) return [];
      return {
        id,
        position,
        size,
        image: pictureOf(creature.imageId, findImage),
        name: creature.name,
        color: COLORS[creature.kind],
        isDraggable: false,
        isSelected: false,
        isFocused: false,
        isHidden: false,
      };
    }),
    !hasProvisionalGrid(scene),
  );
  return model && { ...model, framing: scene.framing ?? null };
}

function toModel(
  { image, grid }: { image: { fileId: string; width: number; height: number }; grid: Grid },
  findImage: FindImage,
  tokens: MapToken[],
  hasGrid: boolean,
): MapModel | null {
  const source = findImage(image.fileId);
  if (source === undefined) return null;
  const { width, height } = image;
  return { image: { source, width, height }, grid: { ...grid, isShown: hasGrid }, tokens };
}
